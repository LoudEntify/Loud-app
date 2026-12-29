// lib/player/feedSession.js — one viewer, watching, kept on the right feed.
//
// lib/player/feedRules.js says what a viewer receives: the show's final
// product, one stream, from the audience room; and when that is not
// there, the one camera on air from the show's own room. This is the
// part that does it, for the website's player and the phone's alike:
// which room to be in, what to ask that room for, and how to move from
// one feed to the other without the screen going dark.
//
// ── MOVING BETWEEN THE TWO ────────────────────────────────────
// A viewer is only ever moved by opening the other room first, with
// what is on screen left alone, and letting go of the old one once the
// new picture has been drawn. The screen's own stage already holds a
// picture until the next has a frame (programStage.js, ProgramStage.js),
// so a move is a cut like any other.
//
//   camera on air -> final product   the server says the final product
//       is there now (asked every few seconds while a show is starting,
//       then every half minute). The audience room is opened behind what
//       is on screen, and the stage goes to it when its picture arrives.
//   final product -> camera on air   the final product's picture has
//       been missing for PROGRAM_WAIT_MS (PROGRAM_GONE_MS if it has left
//       the room altogether). The show's own room is opened and the
//       camera on air is asked for.
//
// No React and no DOM, and LiveKit is handed in, so the whole of it runs
// in Node against a stand-in room (tests/program-feed.test.mjs).
import { feedPlan, isProgramIdentity, PROGRAM_WAIT_MS, PROGRAM_GONE_MS, PROGRAM_RETRY_MS, recheckDelayMs } from './feedRules.js';
import { parseRoomState, stageFor, isPerformerIdentity, roleOfIdentity, rolesInRoom } from './liveRoomRules.js';
import { lookFor } from '../program.js';

const WHOLE = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
const PLAIN = Object.freeze({ lut: 'none', strength: 1 });
const CUT = Object.freeze({ type: 'cut', durationMs: 0 });
/** After the stage has been asked to go to the other feed, how long before the old one is let go whatever the stage says. */
export const LET_GO_AFTER_MS = 4000;

const isVideo = (pub) => String(pub?.kind ?? '') === 'video' && pub?.source !== 'screen_share';
const isAudio = (pub) => String(pub?.kind ?? '') === 'audio';
const each = (map, fn) => { try { map?.forEach?.(fn); } catch { /* a room that is closing */ } };

/**
 * @param show     () => the show row ({ id, performance_mode, versus_view, active_performer_slot, orientation, look })
 * @param ask      async ({ want, check }) => { mode, room, url, token } : GET /api/viewer/show/:id/feed
 * @param livekit  { Room, RoomEvent } from livekit-client
 * @param held     () => [identity] : the pictures the stage has on screen now
 * @param onChange () => void : something to draw has changed
 * @param onMove   (what) => void : 'reconnecting' | 'live' for the room being watched, 'program' | 'direct' when the feed changes
 * @param onRoom   (room, kind) => void : a room has been made, before it is joined (for a player's own listeners)
 * @param beforeJoin async () => void : run once before the first room is joined (the phone sets its sound up)
 */
export function createFeedSession({
  show = () => null,
  ask,
  livekit,
  held = () => [],
  onChange = () => {},
  onMove = () => {},
  onRoom = null,
  beforeJoin = null,
  roomOptions = { adaptiveStream: false },
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
  now = () => Date.now(),
} = {}) {
  const { Room, RoomEvent } = livekit;
  const rooms = { program: null, direct: null };   // kind -> { kind, room }
  let mode = null;                 // the feed being drawn: 'program' | 'direct'
  let closedFn = null;
  let over = false;
  let lastProgramIdentity = null;
  let directSince = 0;
  let programFailedAt = -Infinity;
  let recheckTimer = null;
  let waitTimer = null;            // the final product's picture is missing
  let waitingMs = 0;
  let letGoTimer = null;
  let opening = null;              // the other room, being opened behind what is on screen
  let moves = 0;

  const clear = (t) => { if (t != null) timers.clear(t); return null; };

  // ── what each room has ──────────────────────────────────────
  /** Everyone sending a picture: [{ identity, participant, publication, track }] (track only once it has arrived). */
  function pictures(entry, wanted = () => true) {
    const out = [];
    each(entry?.room?.remoteParticipants, (p) => each(p.trackPublications, (pub) => {
      if (isVideo(pub) && !pub.isMuted && wanted(p.identity)) out.push({ identity: p.identity, participant: p, publication: pub, track: pub.track || null });
    }));
    return out;
  }
  const programPictures = () => pictures(rooms.program, isProgramIdentity);
  const cameras = () => pictures(rooms.direct, (id) => !isProgramIdentity(id));
  const arrived = (list) => list.filter((c) => c.track);

  /** What the show's own room says should be on screen, from the cameras that are sending (arrived here or not). */
  function directStage() {
    const s = show() || {};
    const note = parseRoomState(rooms.direct?.room?.metadata);
    const inRoom = cameras();
    const roles = rolesInRoom(inRoom);
    const layers = stageFor({
      cameras: inRoom,
      mode: s.performance_mode === 'versus' || s.performance_mode === 'group' ? s.performance_mode : 'solo',
      view: note.versusView || s.versus_view || 'conversation',
      cut: note.cut,
      slot: s.active_performer_slot || 'a',
      orientation: s.orientation,
    });
    const showLook = note.look || s.look || null;
    return {
      note,
      showLook,
      roles,
      layers: layers.map((L) => ({ identity: L.camera.identity, role: L.role, rect: L.rect, look: lookFor(note, roles.get(L.camera.identity) || roleOfIdentity(L.camera.identity), showLook) })),
    };
  }

  // ── asking each room for what is wanted, and nothing else ───
  function sync() {
    if (over) return;
    const onScreen = held() || [];
    const p = rooms.program;
    if (p) {
      const everyone = [];
      each(p.room.remoteParticipants, (part) => everyone.push({ identity: part.identity }));
      const plan = feedPlan({ mode: 'program', available: everyone });
      each(p.room.remoteParticipants, (part) => each(part.trackPublications, (pub) => {
        // The sound is taken only once this is the feed being watched:
        // on a phone a sound that has arrived is a sound that plays.
        const want = isVideo(pub) ? plan.video.includes(part.identity) : isAudio(pub) ? mode === 'program' && plan.audio.includes(part.identity) : false;
        subscribe(pub, want);
      }));
    }
    const d = rooms.direct;
    if (d) {
      const everyone = [];
      each(d.room.remoteParticipants, (part) => everyone.push({ identity: part.identity }));
      const asked = mode === 'direct' ? directStage().layers.map((L) => L.identity) : [];
      const plan = feedPlan({ mode: 'direct', available: everyone, asked, shown: onScreen, isPerformer: isPerformerIdentity });
      each(d.room.remoteParticipants, (part) => each(part.trackPublications, (pub) => {
        const want = isVideo(pub) ? plan.video.includes(part.identity) : isAudio(pub) ? mode === 'direct' && plan.audio.includes(part.identity) : false;
        subscribe(pub, want);
      }));
    }
    // The feed that was left has gone from the screen: let it go.
    if (mode === 'program' && d && !onScreen.some((id) => !isProgramIdentity(id)) && onScreen.some(isProgramIdentity)) drop('direct');
    watchProgram();
  }
  // What each track was last asked for, so a room is told once and not
  // every time something else in it changes. Nothing is taken unless
  // asked for (the rooms are joined with autoSubscribe off).
  const askedFor = new WeakMap();
  function subscribe(pub, want) {
    if (!pub || Boolean(askedFor.get(pub)) === Boolean(want)) return;
    askedFor.set(pub, Boolean(want));
    try { pub.setSubscribed?.(Boolean(want)); } catch { /* a track that has gone */ }
  }

  // ── rooms ───────────────────────────────────────────────────
  async function join(kind, where) {
    const room = new Room(roomOptions);
    const entry = { kind, room };
    const changed = () => { if (!over && rooms[kind] === entry) { sync(); onChange(); } };
    for (const e of [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.RoomMetadataChanged]) room.on(e, changed);
    room.on(RoomEvent.Reconnecting, () => { if (!over && rooms[kind] === entry && mode === kind) onMove('reconnecting'); });
    room.on(RoomEvent.Reconnected, () => { if (!over && rooms[kind] === entry) { if (mode === kind) onMove('live'); changed(); } });
    room.on(RoomEvent.Disconnected, (reason) => lost(entry, reason));
    try { onRoom?.(room, kind); } catch { /* a listener must not stop a viewer getting in */ }
    await room.connect(where.url, where.token, { autoSubscribe: false });
    return entry;
  }
  function drop(kind) {
    const entry = rooms[kind];
    if (!entry) return;
    rooms[kind] = null;
    if (kind === 'program') waitTimer = clear(waitTimer);
    try { Promise.resolve(entry.room.disconnect()).catch(() => {}); } catch { /* closing */ }
  }
  /** LiveKit has given up on a room. */
  function lost(entry, reason) {
    if (over || rooms[entry.kind] !== entry) return;
    rooms[entry.kind] = null;
    if (entry.kind !== mode) { onChange(); return; }      // the one behind: nothing on screen depended on it
    // The one being watched. If the other is open and has a picture, it
    // is the feed now; otherwise the link above starts again.
    const other = entry.kind === 'program' ? 'direct' : 'program';
    if (rooms[other]) { setMode(other); return; }
    end(reason ? String(reason) : 'closed');
  }
  function end(why) {
    if (over) return;
    const fn = closedFn;
    stop();
    try { fn?.(why); } catch { /* the link must not break */ }
  }
  function stop() {
    over = true;
    recheckTimer = clear(recheckTimer); waitTimer = clear(waitTimer); letGoTimer = clear(letGoTimer);
    for (const kind of ['program', 'direct']) { const e = rooms[kind]; rooms[kind] = null; try { Promise.resolve(e?.room.disconnect()).catch(() => {}); } catch { /* closing */ } }
  }

  function setMode(next) {
    if (mode === next) return;
    const from = mode;
    mode = next;
    if (from) moves += 1;
    letGoTimer = clear(letGoTimer);
    if (next === 'direct') {
      directSince = now();
      scheduleRecheck();
      // The final product is why we are here: it had no picture. Its
      // last frame stays on the stage until a camera has one.
      if (from === 'program') drop('program');
    } else {
      recheckTimer = clear(recheckTimer);
      // The camera stays until the stage has drawn the final product,
      // and is let go then (sync) or after a few seconds regardless.
      if (rooms.direct) letGoTimer = timers.set(() => { letGoTimer = null; if (mode === 'program') { drop('direct'); onChange(); } }, LET_GO_AFTER_MS);
    }
    sync();
    if (from) onMove(next);
    onChange();
  }

  // ── the final product, watched for ──────────────────────────
  function watchProgram() {
    if (over || !rooms.program) { waitTimer = clear(waitTimer); return; }
    const has = arrived(programPictures()).length > 0;
    if (has) {
      waitTimer = clear(waitTimer);
      lastProgramIdentity = programPictures()[0].identity;
      // It was opened behind the camera on air, and now has a picture.
      if (mode === 'direct') setMode('program');
      return;
    }
    // In the room with no picture yet, it is given time. Gone from the
    // room, it is not coming back by itself.
    let inRoom = false;
    each(rooms.program.room.remoteParticipants, (p) => { if (isProgramIdentity(p.identity)) inRoom = true; });
    const ms = inRoom ? PROGRAM_WAIT_MS : PROGRAM_GONE_MS;
    if (waitTimer == null || ms < waitingMs) {
      waitTimer = clear(waitTimer);
      waitingMs = ms;
      waitTimer = timers.set(() => { waitTimer = null; programMissing(); }, ms);
    }
  }
  async function programMissing() {
    if (over || !rooms.program || arrived(programPictures()).length) return;
    programFailedAt = now();
    if (mode === 'direct') { drop('program'); scheduleRecheck(); return; }   // it never came: carry on as we were
    // It was the feed being watched. Open the show's own room.
    if (opening) return;
    opening = (async () => {
      try {
        const where = await ask({ want: 'direct' });
        if (over) return;
        const entry = await join('direct', where);
        if (over) { try { entry.room.disconnect(); } catch { /* closing */ } return; }
        rooms.direct = entry;
        setMode('direct');
      } catch (e) {
        end(`no way in to the cameras: ${String(e?.message || e)}`);
      } finally { opening = null; }
    })();
    await opening;
  }

  // ── the camera on air, and asking whether the final product is there yet ──
  function scheduleRecheck() {
    recheckTimer = clear(recheckTimer);
    if (over || mode !== 'direct') return;
    recheckTimer = timers.set(() => { recheckTimer = null; recheck(); }, recheckDelayMs(now() - directSince));
  }
  async function recheck() {
    if (over || mode !== 'direct' || rooms.program || opening) return;
    if (now() - programFailedAt < PROGRAM_RETRY_MS) { scheduleRecheck(); return; }
    opening = (async () => {
      try {
        const said = await ask({ check: true });
        if (over || mode !== 'direct' || said?.mode !== 'program') return;
        const where = await ask({});
        if (over || mode !== 'direct' || where?.mode !== 'program') return;
        const entry = await join('program', where);
        if (over || mode !== 'direct') { try { entry.room.disconnect(); } catch { /* closing */ } return; }
        rooms.program = entry;
        sync();          // asks for its picture; the stage goes to it when it has arrived (watchProgram)
      } catch { /* asked again next time */ } finally { opening = null; }
    })();
    await opening;
    if (!rooms.program) scheduleRecheck();
  }

  return {
    /** Join whichever room the server says. Throws if there was no way in; the link above tries again. */
    async open() {
      const where = await ask({});
      if (over) return;
      if (beforeJoin) await beforeJoin();
      const kind = where?.mode === 'program' ? 'program' : 'direct';
      const entry = await join(kind, where);
      if (over) { try { entry.room.disconnect(); } catch { /* closing */ } return; }
      rooms[kind] = entry;
      setMode(kind);
    },
    onClosed(fn) { closedFn = fn; },
    async close() { closedFn = null; stop(); },

    /** The stage has changed what it is showing: something may be let go. */
    stageChanged() {
      if (over) return;
      const had = Boolean(rooms.direct);
      sync();
      if (had !== Boolean(rooms.direct)) onChange();
    },

    /**
     * What to draw and what to play.
     * @returns { mode, feeds, layers, transition, lookOf, audio, picture }
     *   feeds   [{ identity, participant, publication, track }] : every picture that has arrived
     *   layers  [{ identity, role, rect, look }] : what should be on screen
     *   audio   [{ identity, participant, publication, track }] : the sound of the feed being watched
     *   picture true when a picture asked for has arrived
     */
    view() {
      const feeds = [...arrived(programPictures()), ...arrived(cameras())];
      let layers = [];
      let transition = CUT;
      let lookOf = () => PLAIN;
      if (mode === 'program') {
        // The looks and the transition are already in the picture.
        const id = programPictures()[0]?.identity || lastProgramIdentity;
        layers = id ? [{ identity: id, role: 'full', rect: WHOLE, look: PLAIN }] : [];
      } else if (mode === 'direct') {
        const st = directStage();
        layers = st.layers;
        transition = st.note.transition;
        lookOf = (identity) => (isProgramIdentity(identity) ? PLAIN : lookFor(st.note, st.roles.get(identity) || roleOfIdentity(identity), st.showLook));
      }
      const audio = [];
      const from = mode === 'program' ? rooms.program : rooms.direct;
      each(from?.room?.remoteParticipants, (p) => each(p.trackPublications, (pub) => {
        const mine = mode === 'program' ? isProgramIdentity(p.identity) : isPerformerIdentity(p.identity);
        if (isAudio(pub) && pub.track && mine) audio.push({ identity: p.identity, participant: p, publication: pub, track: pub.track });
      }));
      const have = new Set(feeds.map((f) => f.identity));
      return { mode, feeds, layers, transition, lookOf, audio, picture: layers.some((L) => have.has(L.identity)) };
    },

    /** The room being watched, for the things a player asks LiveKit itself (may sound play?). */
    room() { return rooms[mode]?.room || null; },
    /** For the tests and for a fault report. */
    debug() { return { mode, moves, rooms: { program: Boolean(rooms.program), direct: Boolean(rooms.direct) }, waitingForProgram: waitTimer != null, rechecking: recheckTimer != null }; },
  };
}
