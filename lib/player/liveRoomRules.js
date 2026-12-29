// lib/player/liveRoomRules.js
// ─────────────────────────────────────────────────────────────
// Watching a show in its own room: the rules, with no browser, no phone
// and no LiveKit in them, so the website and the app share them and
// they run in plain Node.
//
// Korey, 1 Dec: "We had connection and disconnection issues mid show.
// We need to implement the most effective fix for the audio and video
// connection issue so that viewers do not lose artist audio or video at
// any time. Except if the artist closes the show."
//
// What "do not lose" is made of, here:
//
//   1. A viewer's connection that drops is put back, by itself, for as
//      long as the show is live. It never gives up and it never asks
//      the viewer to do anything (`createLiveLink`).
//   2. While it is being put back the screen says so, in words, in
//      the place the picture was. It never shows an error to press.
//   3. A camera going away never leaves an empty screen: the picture
//      falls back to the artist's main camera, then to any camera
//      (`onAirCamera`).
//   4. Sound and picture are separate. Losing the camera on air does
//      not touch the artist's sound.
//
// What it cannot do: if the ARTIST's phone loses its connection, there
// is nothing to show until it is back. The viewer stays in the room and
// the picture returns the moment the artist does.
// ─────────────────────────────────────────────────────────────

import { composeLayout } from '../pipeline/compositor.js';
import { GROUP_MODE, GROUP_SLOTS } from '../pipeline/groupShow.js';
import { readProgramNote, programNote } from '../program.js';

/** 'contestant-{slot}-…' and 'camfeed-{slot}-{role}-…', as the room names them. */
export function roleOfIdentity(identity) {
  if (typeof identity !== 'string') return null;
  if (identity.startsWith('contestant-')) return 'main';
  if (identity.startsWith('camfeed-')) { const r = identity.split('-')[2] || null; return r === 'wide' ? 'main' : r; }
  return null;
}
export function slotOfIdentity(identity) {
  if (typeof identity !== 'string') return null;
  if (identity.startsWith('contestant-') || identity.startsWith('camfeed-')) return identity.split('-')[1] || null;
  return null;
}

/** The cuts the artist's own device takes, in order, once a paired camera holds Main. */
export const OWN_DEVICE_CUTS = Object.freeze(['side', 'close']);

/**
 * The job each picture in the room holds: Map(identity → role).
 *
 * Korey, 13 Dec: "Add camera is adding only close camera at every point
 * in time. No wide, or other camera options." A phone can now be added
 * as the Main camera, which left a question nothing answered: the
 * artist's own device and that phone both read as `main`, and which one
 * a viewer saw was whichever the room listed first.
 *
 * The rule, per side of the stage:
 *   - A paired camera given Main IS the main camera.
 *   - The artist's own device then takes the first of Side, Close that
 *     no paired camera holds (lib/rig.js has said so since 2 Nov: "it
 *     takes wide unless a paired device already holds it, and side
 *     otherwise").
 *   - With all three held by paired cameras, the artist's own device
 *     holds no cut ('spare'). It is still the picture of last resort.
 *
 * With no paired Main, nothing changes: the artist's device is Main.
 * Every screen that draws the show uses this one function, so the
 * controller and every viewer agree about which picture a cut means.
 */
export function rolesInRoom(cameras = []) {
  const list = (Array.isArray(cameras) ? cameras : []).filter((c) => c && typeof c.identity === 'string');
  const roles = new Map();
  const paired = {};   // slot → Set of roles paired cameras hold
  for (const c of list) {
    if (!c.identity.startsWith('camfeed-')) continue;
    const slot = slotOfIdentity(c.identity) || 'a';
    (paired[slot] = paired[slot] || new Set()).add(roleOfIdentity(c.identity));
  }
  for (const c of list) {
    const plain = roleOfIdentity(c.identity);
    if (!c.identity.startsWith('contestant-')) { roles.set(c.identity, plain); continue; }
    const held = paired[slotOfIdentity(c.identity) || 'a'];
    if (!held || !held.has('main')) { roles.set(c.identity, 'main'); continue; }
    roles.set(c.identity, OWN_DEVICE_CUTS.find((r) => !held.has(r)) || 'spare');
  }
  return roles;
}

/** One picture's job, given everything in the room with it. */
export function roleInRoom(identity, cameras = []) {
  const roles = rolesInRoom(cameras);
  return roles.has(identity) ? roles.get(identity) : roleOfIdentity(identity);
}

/**
 * What the main device last said is on air, read from the room's own
 * note (its metadata). Anything unreadable is the plain answer: the
 * main camera. Returns { cut, versusView }.
 */
export function parseRoomState(metadata) {
  // Since 2 December the note is the whole programme (lib/program.js):
  // the camera on air and also the look on each camera, how cuts are
  // made, and who is choosing. { cut, versusView } are where they were.
  return readProgramNote(metadata);
}

/** The note the server writes for the room. Small, and only what a viewer's screen needs. */
export function roomStateFor({ cut, versusView, program = null, showLook = null } = {}) {
  return programNote(program || { cut }, { versusView, showLook });
}

/**
 * The camera to show for a cut, from the cameras that are sending.
 * `cameras` is [{ identity, ... }]. The asked-for camera on that side
 * of the stage, then that side's main camera, then anything from that
 * side, then anything at all: a picture is always better than none.
 */
export function onAirCamera(cameras = [], { cut = 'main', slot = 'a' } = {}) {
  const list = (Array.isArray(cameras) ? cameras : []).filter((c) => c && typeof c.identity === 'string');
  if (!list.length) return null;
  const mine = list.filter((c) => { const s = slotOfIdentity(c.identity); return !s || s === slot; });
  const want = cut === 'wide' ? 'main' : cut;
  // Who holds which cut depends on who else is here (rolesInRoom): a
  // paired camera given Main is Main, and the artist's own device moves
  // to a cut nobody holds.
  const roles = rolesInRoom(mine);
  return mine.find((c) => roles.get(c.identity) === want)
    || mine.find((c) => roles.get(c.identity) === 'main')
    || mine[0]
    || list[0];
}

/**
 * What a viewer's screen draws: one picture for a solo show, two for
 * Versus, each with where it goes as shares of the space (0 to 1).
 *
 * The Versus shapes are the compositor's own (lib/pipeline/compositor.js:
 * the two halves, or one artist full with the other in the lower right
 * corner), so a show looks the same watched here as it does recorded.
 * An artist whose camera is not there is left out and the other fills
 * the screen. Returns [] when nobody is sending.
 *
 * @returns {{ camera, slot, role:'full'|'half'|'corner', rect:{x,y,w,h} }[]}
 */
export function stageFor({ cameras = [], mode = 'solo', view = 'conversation', cut = 'main', slot = 'a', orientation } = {}) {
  const list = (Array.isArray(cameras) ? cameras : []).filter((c) => c && typeof c.identity === 'string');
  if (!list.length) return [];
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  const of = (s) => list.filter((c) => slotOfIdentity(c.identity) === s);
  // A group show (docs/GROUP_SHOW.md): a grid of everybody whose picture
  // is arriving while they talk; the performer with the others as
  // thumbnails while one performs. One picture per artist: the camera
  // their own device sends, or a paired one that holds Main.
  if (mode === GROUP_MODE) {
    const present = GROUP_SLOTS.filter((s) => of(s).length > 0);
    if (!present.length) return [{ camera: list[0], slot: 'a', role: 'full', rect: whole }];
    const g = composeLayout({ mode: GROUP_MODE, view, orientation, present });
    return g.layers.map((layer) => ({
      camera: onAirCamera(of(layer.slot), { cut: 'main', slot: layer.slot }),
      slot: layer.slot,
      role: layer.role,
      rect: { x: layer.rect.x / g.w, y: layer.rect.y / g.h, w: layer.rect.w / g.w, h: layer.rect.h / g.h },
    })).filter((l) => l.camera);
  }
  if (mode !== 'versus') return [{ camera: onAirCamera(list, { cut, slot }), slot, role: 'full', rect: whole }];
  const here = { a: of('a').length > 0, b: of('b').length > 0 };
  if (!here.a && !here.b) return [{ camera: list[0], slot: 'a', role: 'full', rect: whole }];
  const layout = composeLayout({ mode: 'versus', view, orientation, healthy: here });
  return layout.layers.map((layer) => ({
    // The cut is the first artist's choice among their own cameras.
    camera: onAirCamera(of(layer.slot), { cut: layer.slot === 'a' ? cut : 'main', slot: layer.slot }),
    slot: layer.slot,
    role: layer.role,
    rect: { x: layer.rect.x / layout.w, y: layer.rect.y / layout.h, w: layer.rect.w / layout.w, h: layer.rect.h / layout.h },
  })).filter((l) => l.camera);
}

/** Whose sound a viewer hears: the artists', never a camera on a stand. */
export const isPerformerIdentity = (identity) => typeof identity === 'string' && identity.startsWith('contestant-');

/** How long to wait before trying again: quick at first, never longer than eight seconds. */
export function reconnectDelayMs(attempt) {
  const n = Math.max(0, Math.floor(Number(attempt) || 0));
  return Math.min(8000, 500 * 2 ** Math.min(n, 4));
}

/** Where the viewer is in the show, for stamping a reaction or a vote. */
export function livePositionMs(show, nowMs = Date.now()) {
  const started = show?.actual_started_at ? Date.parse(show.actual_started_at) : NaN;
  return Number.isFinite(started) ? Math.max(0, nowMs - started) : 0;
}

/** A name for this viewer in the room. Viewers publish nothing; it only has to be unlike anyone else's. */
export function viewerIdentity(seed = '') {
  const tail = Math.random().toString(36).slice(2, 10);
  const clean = String(seed || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
  return `viewer-${clean || 'guest'}-${tail}`;
}

/**
 * Keeps a viewer connected for as long as they are watching.
 *
 * @param connect   async () => ({ onClosed(fn), close() }) — open one
 *                  connection. It rejects if it could not be opened.
 *                  `onClosed` is called if it later drops for good.
 * @param onState   (state, detail) => void
 *                  'connecting' | 'live' | 'reconnecting' | 'stopped'
 * @param timers    { set(fn, ms), clear(id) }
 *
 * Returns { start(), stop(), retryNow(), state() }. `stop` is the only
 * thing that ends it: the viewer leaving, or the show being over.
 */
export function createLiveLink({ connect, onState = () => {}, timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) } }) {
  let state = 'stopped';
  let conn = null;
  let attempt = 0;
  let timer = null;
  let run = 0;

  const say = (next, detail) => { state = next; try { onState(next, detail); } catch { /* a listener must not break the link */ } };
  const clearTimer = () => { if (timer != null) { timers.clear(timer); timer = null; } };

  async function open(mine) {
    if (mine !== run) return;
    clearTimer();
    let c = null;
    try {
      c = await connect();
    } catch (e) {
      if (mine !== run) return;
      again(mine, String(e?.message || e));
      return;
    }
    if (mine !== run) { try { await c?.close?.(); } catch { /* closing */ } return; }
    conn = c;
    attempt = 0;
    say('live');
    c?.onClosed?.((why) => {
      if (mine !== run || conn !== c) return;
      conn = null;
      again(mine, why ? String(why) : null);
    });
  }

  function again(mine, why) {
    if (mine !== run) return;
    const wait = reconnectDelayMs(attempt);
    attempt += 1;
    say('reconnecting', { attempt, waitMs: wait, why: why || null });
    clearTimer();
    timer = timers.set(() => { timer = null; open(mine); }, wait);
  }

  return {
    state: () => state,
    start() {
      if (state !== 'stopped') return;
      run += 1;
      attempt = 0;
      say('connecting');
      open(run);
    },
    /** Try at once: the app came back to the front, or the network returned. */
    retryNow() {
      // Only while waiting out the timer. If a try is already under
      // way there is nothing to hurry, and two at once would leave a
      // second connection open that nobody is holding.
      if (state !== 'reconnecting' || timer == null) return;
      const mine = run;
      clearTimer();
      open(mine);
    },
    async stop() {
      run += 1;
      clearTimer();
      const c = conn;
      conn = null;
      say('stopped');
      try { await c?.close?.(); } catch { /* closing */ }
    },
  };
}
