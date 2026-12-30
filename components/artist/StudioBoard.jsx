'use client';
// components/artist/StudioBoard.jsx — the studio: the controller's board.
//
// Korey, 8 Dec 2026: "on the web app, the default setting is that the web
// app user is the controller unless otherwise assigned. So when the user
// finishes Kit check and moves into the studio, the board they see is the
// controller board with all the set up and functionality that allows them
// to choose shots, transitions, techniques, colour grades, sound setting,
// prompts, other functionalities that the controller can view and adjust
// from one dashboard. Separated by functions."
//
// One page, in sections (lib/board/sections.js):
//   PICTURE    what viewers see, the camera being lined up with the look
//              being tried, every camera sending, Take
//   DIRECTION  Auto or Manual, the pace, the moves the director may use,
//              the transition and its length
//   COLOUR     the look on the camera lined up, or on every camera
//   SOUND      the sound desk: voice, backing track, cues, set list
//   PROMPTS    a question or a vote for the audience
//   DEVICES    every paired camera, and adding one
//   AUDIENCE   who is watching and what they say
//
// THIS COMPUTER'S PART. The board is the controller wherever it is open.
// If the show is not being performed from another device, this computer
// performs it as well: its camera is the main camera and its microphone
// is the show's sound (lib/artistPublish.js), started when the show
// starts. If a phone is already performing, this computer stays out and
// only controls, and says so, with a button to perform from here instead.
//
// WHAT IS ON AIR is the server's (lib/program.js). Every control here
// asks the server through one route and shows the answer, so a phone's
// controller and this board never disagree about what viewers see.
//
// A Versus has one more section, Stage: Conversation, Perform, and the
// request the other artist answers. Its picture is both artists, laid
// out as viewers get it (lib/player/liveRoomRules.js stageFor). The
// director does not cut in a Versus; the two artists choose the view.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { api } from '../../lib/viewerApi';
import { track } from '../../lib/telemetry';
import { useArtistPublish } from '../../lib/artistPublish';
import { describePublishing, canRetry, isPublishing } from '../../lib/publishing';
import { getAudioHost, getAudioHostVersion, subscribeAudioHost } from '../../lib/audioHost';
import { useShowRoom } from '../../lib/board/useShowRoom';
import { useProgramme } from '../../lib/board/useProgramme';
import { BOARD_SECTIONS, sectionsFor, boardLayout, boardPart, directorLine, clock } from '../../lib/board/sections.js';
import { roleOfIdentity, slotOfIdentity, onAirCamera, stageFor, rolesInRoom } from '../../lib/player/liveRoomRules';
import { lookFor, lookIsOn, MAX_TRANSITION_MS } from '../../lib/program';
import { LOOK_CHOICES, TRANSITION_CHOICES, TECHNIQUES, PACES, normaliseDirection } from '../../lib/direction';
import { TRANSITIONS } from '../../lib/pipeline/transitions';
import { SHOW_PROMPTS } from '../../lib/showPrompts';
import { mergeComments, newestCommentId } from '../../lib/chatMerge';
import { deviceRows, connectedRoles, removeLine } from '../../lib/pairedDevices.js';
import { readChoice, deviceConstraint } from '../../lib/deviceChoice.js';
import { Skeleton, ErrorState, OfflineBar } from '../viewer/States';
import { Eye, Plus } from '../viewer/Icons';
import AudioDeckPanel from '../AudioDeckPanel';
import AddCamera from './AddCamera';
import { StageBox, FeedTile, WHOLE, cameraLabel } from './board/Stage';
import { GroupStage, GroupVoices } from './board/GroupStage';
import { useGroupStage } from '../../lib/board/useGroupStage';
import { onAirLine } from '../../lib/board/groupStageWords';
import CameraRemote from './board/CameraRemote';
import Techniques from './board/Techniques';
import CutThumbs from './board/CutThumbs';
import PerformBar from './board/PerformBar';
import { directing } from '../../lib/program';
import { cueChoiceBlocked } from '../../lib/director/performances.js';
import { useCueFollow } from '../../lib/board/useCueFollow';
import { showCues, cueProgramChange, musicMs } from '../../lib/cueTake';
import { useSoundFacts } from '../../lib/board/useSoundFacts';

const PACE_LABEL = { calm: 'Calm', balanced: 'Balanced', lively: 'Lively' };
const STATE_WORD = { connected: 'Connected', away: 'Not connected', waiting: 'Waiting', expired: 'Ran out' };
const HOLD_TO_END_MS = 1500;

function Section({ id, children, extra = null }) {
  const s = BOARD_SECTIONS.find((x) => x.key === id);
  return (
    <section className="v-board-card" id={`board-${id}`} aria-labelledby={`board-${id}-title`} data-testid={`board-${id}`}>
      <header className="v-board-card-head">
        <div className="v-col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
          <h2 className="v-board-title" id={`board-${id}-title`}>{s.title}</h2>
          <span className="v-muted" style={{ fontSize: 13 }}>{s.hint}</span>
        </div>
        {extra}
      </header>
      {children}
    </section>
  );
}

export default function StudioBoard({ showId }) {
  const router = useRouter();
  const { session, loading, accessToken } = useSession();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [tick, setTick] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [width, setWidth] = useState(1280);
  const [picked, setPicked] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(null);
  const [goingLive, setGoingLive] = useState(false);
  const [ending, setEnding] = useState(false);
  const [holdPct, setHoldPct] = useState(0);
  const [notice, setNotice] = useState(null);
  const [comments, setComments] = useState([]);
  const [direction, setDirection] = useState(null);
  const [directionSave, setDirectionSave] = useState('idle');
  const [pairings, setPairings] = useState({ state: 'loading', list: [] });
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [cueSheet, setCueSheet] = useState(null);   // the sheet saved for the track loaded in the sound desk
  const trackPlayer = useRef(null);                 // the sound desk's track player, for where the music is
  const trackDelay = useRef(0);                     // the earphone delay the sound desk measured, in ms
  const [techFor, setTechFor] = useState(null);   // the paired camera the Techniques section acts on, when chosen there
  const [prompt, setPrompt] = useState({ body: '', options: ['', ''] });
  const lastComment = useRef(0);
  const holdRef = useRef(null);
  const saveTimer = useRef(null);
  const previewRef = useRef(null);
  const beatRef = useRef(null);

  const show = data?.show; const slot = data?.slot || 'a';
  const live = Boolean(tick?.live ?? (show?.actual_started_at && !show?.actual_ended_at));
  const landscape = show?.orientation === 'landscape';
  // The sound facts of a show this computer is performing (lib/board/useSoundFacts.js). A ref, because the heartbeat and the cuts above the hook need to reach it.
  const soundRef = useRef(null);
  const { program, programRef, showLook, setShowLook, hear, change, said, say } = useProgramme({ showId, accessToken, getAudio: () => soundRef.current?.now() || null });

  useEffect(() => { if (!loading && !session) router.replace('/signup?trigger=perform'); }, [loading, session, router]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { const read = () => setWidth(window.innerWidth); read(); window.addEventListener('resize', read); return () => window.removeEventListener('resize', read); }, []);

  // ── the show ──────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!accessToken) return;
    const r = await api(`/api/artist/shows/${showId}/console`, { accessToken });
    if (!r.ok) { setErr(r.data?.error || 'Could not open the studio.'); return; }
    setData(r.data); hear(r.data.program); setShowLook((l) => l ?? r.data.show?.look ?? null);
  }, [accessToken, showId, hear, setShowLook]);
  useEffect(() => { load(); }, [load]);

  // The heartbeat: keeps delivery checked, and brings the viewer count,
  // the open prompt and the programme. It carries no camera (v: 2).
  useEffect(() => {
    if (!accessToken || !show?.id) return undefined;
    let stop = false;
    const beat = async () => {
      // With the sound facts of the last few seconds when this computer is
      // the one performing (20 Dec): what the voice is doing now, and about
      // every twenty seconds a chunk of half-second bins.
      const r = await api(`/api/artist/shows/${showId}/tick`, { method: 'POST', accessToken, body: { v: 2, healthy: { a: true, b: true }, audio: soundRef.current?.report() || undefined } });
      if (r.ok && r.data?.audioKept) soundRef.current?.kept(r.data.audioKept);
      if (!stop && r.ok) { setTick(r.data); hear(r.data?.program); }
      const c = await api(`/api/viewer/comments?show=${showId}&after=${lastComment.current}`);
      if (!stop && c.ok && c.data.comments.length) { lastComment.current = newestCommentId(lastComment.current, c.data.comments); setComments((p) => mergeComments(p, c.data.comments, 60)); }
    };
    beat();
    beatRef.current = beat;
    const t = setInterval(beat, 3000);
    return () => { stop = true; beatRef.current = null; clearInterval(t); };
  }, [accessToken, show?.id, showId, hear]);

  // The director's next cut is due at a known moment (the heartbeat's
  // answer says in how long). One extra heartbeat is sent at that moment,
  // so the cut is made on time instead of on whichever heartbeat is next.
  // The server still decides: this only asks at the right moment.
  //
  // At most one extra heartbeat per shot. If the cut is not made on that
  // one (another screen got there first, or the server could not write
  // it), the ordinary heartbeat picks it up; the board never asks again
  // and again for the same cut.
  const dueInMs = tick?.director?.dueInMs;
  const shot = program.cutSeq;
  const duePlanned = useRef(null);
  const askedFor = useRef(null);
  useEffect(() => {
    if (dueInMs == null || dueInMs > 20000 || askedFor.current === shot) return undefined;
    const at = Date.now() + dueInMs;
    // The same due time heard again on the next heartbeat is not a new plan.
    if (duePlanned.current && duePlanned.current.shot === shot && Math.abs(duePlanned.current.at - at) < 400) return undefined;
    clearTimeout(duePlanned.current?.timer);
    const timer = setTimeout(() => { duePlanned.current = null; askedFor.current = shot; beatRef.current?.(); }, dueInMs + 40);
    duePlanned.current = { at, timer, shot };
    return undefined;
  }, [dueInMs, tick, shot]);
  useEffect(() => () => clearTimeout(duePlanned.current?.timer), []);

  // ── this computer's part ──────────────────────────────────────
  const publish = useArtistPublish({ showId, accessToken, enabled: Boolean(show?.actual_started_at) });
  useEffect(() => {
    if (show?.actual_started_at && !show?.actual_ended_at && publish.phase === 'idle') publish.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.actual_started_at, show?.actual_ended_at, publish.phase]);
  const part = boardPart({ live, publishing: isPublishing(publish.phase), elsewhere: publish.elsewhere });

  // The sound chain: the show's when this computer performs; Kit Check's
  // before the show starts (it is carried in, lib/audioHost.js).
  const [, setHostVersion] = useState(() => getAudioHostVersion());
  useEffect(() => subscribeAudioHost(() => setHostVersion(getAudioHostVersion())), []);
  const host = getAudioHost();
  const nodes = publish.nodes || host.nodes || null;
  const audioContext = publish.audioContext || host.audioContext || null;

  // Before the show: this computer's own camera, so the shot can be
  // framed. It is closed the moment the show starts and the real one opens.
  useEffect(() => {
    if (live || !data || publish.elsewhere) return undefined;
    let s = null; let gone = false;
    (async () => {
      try {
        s = await navigator.mediaDevices.getUserMedia({ video: { ...deviceConstraint(readChoice(window.localStorage).cameraId) }, audio: false });
        if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
        if (previewRef.current) { previewRef.current.srcObject = s; previewRef.current.play().catch(() => {}); }
      } catch { /* no camera here is not an error on a controller */ }
    })();
    return () => { gone = true; s?.getTracks().forEach((t) => t.stop()); };
  }, [live, data, publish.elsewhere]);

  // Leaving mid-show by accident ends this computer's camera and sound.
  useEffect(() => {
    if (!live || part.part !== 'performer') return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [live, part.part]);

  // ── the room: every camera, and what the room has been told ───
  const [roomNote, setRoomNote] = useState(null);
  const onNote = useCallback((note) => { setRoomNote(note); hear(note); if (note.seq > 0 || note.look) setShowLook(note.look || { lut: 'none', strength: 1 }); }, [hear, setShowLook]);
  // A Versus stage is both artists, so the room is read for both; the
  // cameras this board lists and cuts between are this artist's own.
  const isVersus = show?.performance_mode === 'versus';
  // A group show (docs/GROUP_SHOW.md): up to ten artists, each their own
  // picture. The host's board reads the whole room, hears the others,
  // and has the Stage section to choose who performs.
  const isGroup = show?.performance_mode === 'group';
  const { cameras: roomCameras, voices, linkState } = useShowRoom({ roomName: live ? show?.room_name : null, slot, onNote, allSlots: isVersus || isGroup, withVoices: isGroup });
  const cameras = useMemo(() => (isVersus || isGroup ? roomCameras.filter((c) => (slotOfIdentity(c.identity) || 'a') === slot) : roomCameras), [isVersus, isGroup, roomCameras, slot]);
  const group = useGroupStage({ showId, accessToken, enabled: isGroup, note: live ? roomNote : null });
  const groupInRoom = useMemo(() => [...new Set(roomCameras.map((c) => slotOfIdentity(c.identity) || 'a'))], [roomCameras]);
  const versusView = tick?.versusView || show?.versus_view || 'conversation';

  // Which cut each picture holds depends on who else is in the room: a
  // phone added as Main is Main, and this computer's camera moves to a
  // cut nobody holds (lib/player/liveRoomRules.js rolesInRoom).
  const roles = useMemo(() => rolesInRoom(cameras), [cameras]);
  const roleOf = useCallback((identity) => roles.get(identity) ?? roleOfIdentity(identity), [roles]);
  const onAirCam = onAirCamera(cameras, { cut: program.cut, slot });
  const onAirRole = onAirCam ? roleOf(onAirCam.identity) : null;
  const pickedCam = cameras.find((c) => c.identity === picked) || null;
  const previewCam = pickedCam || onAirCam;
  const previewRole = previewCam ? roleOf(previewCam.identity) : null;
  const published = previewRole ? lookFor(program, previewRole, showLook) : (showLook || { lut: 'none', strength: 1 });
  const trying = draft || published;
  const changedLook = Boolean(draft) && (draft.lut !== published.lut || draft.strength !== published.strength);
  const previewIsOnAir = Boolean(previewCam && onAirCam && previewCam.identity === onAirCam.identity);
  useEffect(() => { setDraft(null); }, [previewCam?.identity]);
  const lookOf = useCallback((identity) => lookFor(program, roleOf(identity), showLook), [program, showLook, roleOf]);

  const take = useCallback(async (cam = previewCam, withDraft = true) => {
    const role = cam ? roleOf(cam.identity) : null;
    if (!role || busy) return;
    // Every cut is held by a phone: this computer's camera is the spare.
    if (role === 'spare') { say('Your phones hold every cut, so this camera is the spare. It goes on air only if the others stop.'); return; }
    setBusy('take');
    const what = { take: role };
    if (withDraft && changedLook && cam.identity === previewCam?.identity) what.look = { camera: role, ...trying };
    const r = await change(what);
    setBusy(null);
    if (r.ok) setDraft(null);
  }, [previewCam, busy, changedLook, trying, change, roleOf, say]);
  const applyLook = async (everyCamera = false) => {
    if (busy || (!everyCamera && (!previewRole || !changedLook))) return;
    setBusy('look');
    const r = await change({ look: { camera: everyCamera ? 'all' : previewRole, ...trying } });
    setBusy(null);
    if (r.ok) setDraft(null);
  };

  // The keyboard: 1 2 3 line a camera up, Enter takes it, A is Auto or Manual.
  const keys = useRef({});
  keys.current = { cameras, take, change, program };
  useEffect(() => {
    const down = (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = keys.current; const n = Number(e.key);
      if (n >= 1 && n <= k.cameras.length) { setPicked(k.cameras[n - 1].identity); e.preventDefault(); }
      else if (e.key === 'Enter' && e.target?.tagName !== 'BUTTON' && e.target?.tagName !== 'A') { k.take(); e.preventDefault(); }
      else if (e.key === 'a' || e.key === 'A') { k.change({ mode: k.program.mode === 'manual' ? 'auto' : 'manual' }); e.preventDefault(); }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  // ── direction: the artist's saved settings, changed from the board ──
  useEffect(() => {
    if (!accessToken) return;
    (async () => { const r = await api('/api/artist/direction', { accessToken }); if (r.ok) setDirection(normaliseDirection(r.data?.settings)); })();
  }, [accessToken]);
  const latestDirection = useRef(null); latestDirection.current = direction;
  function changeDirection(fn) {
    const next = normaliseDirection(fn({ ...latestDirection.current }));
    latestDirection.current = next; setDirection(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setDirectionSave('saving');
      const r = await api('/api/artist/direction', { method: 'PUT', accessToken, body: { settings: latestDirection.current } });
      setDirectionSave(r.ok ? 'saved' : 'error');
    }, 500);
  }
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  // ── devices: every paired camera ──────────────────────────────
  const loadPairings = useCallback(async () => {
    if (!accessToken) return;
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'list' } }).catch(() => ({ ok: false }));
    setPairings((was) => (r.ok ? { state: 'ready', list: r.data?.pairings || [], degraded: Boolean(r.data?.degraded) } : was.state === 'ready' ? was : { ...was, state: 'error' }));
  }, [accessToken]);
  useEffect(() => {
    loadPairings();
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadPairings(); }, 5000);
    return () => clearInterval(t);
  }, [loadPairings]);
  const rows = useMemo(() => deviceRows(pairings.list, now), [pairings.list, now]);
  // Paired cameras follow the artist into the show. A phone paired in Kit
  // Check is in the rehearsal room; when the show is live it is pointed
  // at the show's room, and joins it on its next check with the server
  // (a few seconds). The phone app asks for this itself when it performs
  // a show. Until 8 Dec 2026 nothing on the website did, so a show
  // performed from a computer left its paired phones behind.
  const strays = rows.filter((r) => r.state === 'connected' && r.kind === 'camera' && !r.inShow).length;
  const migratedFor = useRef('');
  useEffect(() => {
    if (!live || !accessToken) return;
    const key = `${showId}:${strays}`;
    if (migratedFor.current === key) return;
    migratedFor.current = key;
    api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'migrate', show_id: showId } }).then(() => loadPairings()).catch(() => {});
  }, [live, accessToken, showId, strays, loadPairings]);
  async function removeDevice(id) {
    setBusy(`remove-${id}`);
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'revoke', id } }).catch(() => ({ ok: false }));
    setBusy(null); setConfirm(null);
    if (!r.ok) say('That camera was not removed. Try again.');
    loadPairings();
  }

  // ── the show's own buttons ────────────────────────────────────
  async function goLive() {
    if (goingLive) return; setGoingLive(true); setNotice(null);
    const r = await api(`/api/artist/shows/${showId}/go-live`, { method: 'POST', accessToken });
    setGoingLive(false);
    if (r.ok) { track('show.go_live', { from: 'studio' }, { showId }); await load(); } else setNotice(r.data?.error || 'Could not go live.');
  }
  async function endShow() {
    if (ending) return; setEnding(true);
    const r = await api(`/api/artist/shows/${showId}/end`, { method: 'POST', accessToken });
    if (r.ok) { track('show.ended', {}, { showId }); router.replace(`/artist/post-show/${showId}`); } else { setEnding(false); setNotice(r.data?.error || 'Could not end the show.'); }
  }
  // The show starts on its own at its time, as it does from the phone.
  const slatedAt = show ? Date.parse(show.slated_at) : null;
  useEffect(() => {
    if (!show || live || goingLive || notice || slot !== 'a' || show.actual_started_at || !slatedAt) return;
    if (slatedAt - now <= 0) goLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, show, live, goingLive, notice, slot, slatedAt]);
  function holdStart() { const t0 = Date.now(); clearInterval(holdRef.current); holdRef.current = setInterval(() => { const p = Math.min(100, ((Date.now() - t0) / HOLD_TO_END_MS) * 100); setHoldPct(p); if (p >= 100) { clearInterval(holdRef.current); endShow(); } }, 50); }
  function holdEnd() { clearInterval(holdRef.current); setHoldPct(0); }
  useEffect(() => () => clearInterval(holdRef.current), []);

  // ── a Versus: who is on stage ─────────────────────────────────
  // The same two routes the console used. Conversation is immediate.
  // Perform while the other artist is on stage asks them first, and
  // they hand over or say not yet.
  const pending = tick?.pendingRequest || null;
  async function versus(action) {
    const r = await api(`/api/artist/shows/${showId}/versus`, { method: 'POST', accessToken, body: { action } });
    if (!r.ok) { say(r.data?.error || 'That did not reach the show. Try again.'); return; }
    setTick((t) => ({ ...(t || {}), ...(r.data.view ? { versusView: r.data.view } : {}), ...(r.data.request ? { pendingRequest: r.data.request } : {}) }));
  }
  async function answerRequest(answer) {
    if (!pending) return;
    const r = await api(`/api/artist/shows/${showId}/stage-request`, { method: 'POST', accessToken, body: { requestId: pending.id, answer } });
    if (r.ok) setTick((t) => ({ ...(t || {}), pendingRequest: null, ...(r.data.view ? { versusView: r.data.view } : {}) }));
    else say(r.data?.error || 'That did not reach the show. Try again.');
  }

  async function pushPrompt(p) {
    setBusy('prompt');
    const r = await api('/api/show-prompts', { method: 'POST', accessToken, body: { room: show.room_name, kind: 'choice', body: p.body, options: p.options, source: p.key ? 'saved' : 'composed', key: p.key } });
    setBusy(null);
    if (r.ok) setPrompt({ body: '', options: ['', ''] }); else say(r.data?.error || 'That prompt did not reach your viewers.');
  }
  async function closePrompt() {
    if (!tick?.prompt) return;
    await api('/api/show-prompts', { method: 'PATCH', accessToken, body: { room: show.room_name, promptId: tick.prompt.id } });
  }

  // ── states ────────────────────────────────────────────────────
  // ── the track's cue sheet ───────────────────────────────────
  // Korey, 14 Dec: "is the techniques included in the cue sheet too?"
  // A cue now carries a technique and a look with its cut, and this
  // computer follows the sheet when it is the one playing the track
  // (lib/board/useCueFollow.js says why it never did before). The sound
  // desk says which sheet is saved for the loaded track, hands over the
  // track's player, and says the earphone delay it measured.
  const cueList = useMemo(() => showCues(cueSheet), [cueSheet]);
  const camerasRef = useRef(cameras); camerasRef.current = cameras;
  const followCue = useCallback((cue) => {
    // A cut to a camera that is not sending is skipped, with its
    // technique and its look: whatever is on air stays on air.
    const cam = camerasRef.current.find((c) => slotOfIdentity(c.identity) === slot && roleOf(c.identity) === cue.slot_role);
    if (!cam) return;
    const ask = cueProgramChange(cue);
    if (!ask) return;
    if (programRef.current.cut === ask.take) delete ask.take;
    if (ask.take || ask.look) change(ask, 'cue');
    // The technique is done by a phone's own lens. This computer's
    // camera has none, so a technique on its cue is left out. Not waited
    // for, and never allowed to stop the show.
    if (cue.technique && cam.identity.startsWith('camfeed-')) {
      api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'control', role: cue.slot_role, technique: cue.technique, via: 'cue', audio: soundRef.current?.now() || undefined } }).then(() => loadPairings(), () => {});
    }
  }, [slot, roleOf, change, programRef, accessToken, loadPairings]);
  // ── the sound of the show ───────────────────────────────────
  // Korey, 20 Dec: "implement the sound facts beside each decision."
  // Measured here when this computer performs (the level of the voice,
  // whether it is present, where its phrases start and end, how busy it
  // is), sent on the heartbeat and with each cut. No audio is sent.
  const sound = useSoundFacts({ analyser: nodes?.inputAnalyser || null, active: Boolean(live && !publish.elsewhere && nodes) });
  useEffect(() => {
    const track = () => {
      const hash = cueSheet?.track_hash || null; const p = trackPlayer.current;
      if (!hash || !p || typeof p.getElapsed !== 'function') return null;
      try { return { hash, playing: Boolean(p.isPlaying()), position_ms: Math.max(0, Math.round(musicMs(p.getElapsed() * 1000, trackDelay.current))) }; } catch { return null; }
    };
    soundRef.current = { report: () => sound.report(track()), now: () => sound.now(track()), kept: sound.kept };
    return () => { soundRef.current = null; };
  }, [sound, cueSheet]);
  useCueFollow({
    cues: cueList,
    active: Boolean(live && !publish.elsewhere && nodes),
    getPlayer: useCallback(() => trackPlayer.current, []),
    getDelayMs: useCallback(() => trackDelay.current, []),
    // The sheet cuts only a performance that was given to it (20 Dec, lib/program.js `directing`).
    getMode: useCallback(() => (directing(programRef.current) === 'cue' ? 'auto' : 'manual'), [programRef]),
    onCue: followCue,
  });
  // (Hooks stay above the early returns below.)

  if (err && !data) return <div className="v-live v-board" style={{ padding: 24 }}><ErrorState title="We could not open the studio" body={err} onRetry={() => { setErr(null); load(); }} backHref="/profile" backLabel="Your profile" /></div>;
  if (loading || !data) return <div className="v-live v-board" style={{ padding: 24 }} role="status" aria-label="Loading the studio"><Skeleton h={56} /><div style={{ height: 12 }} /><Skeleton h={480} /></div>;
  if (show.actual_ended_at) { router.replace(`/artist/post-show/${showId}`); return null; }

  const layout = boardLayout(width);
  const slated = Date.parse(show.slated_at);
  const untilSlot = slated - now;
  const inWindow = untilSlot <= 30 * 60000;
  const elapsed = show.actual_started_at ? now - Date.parse(show.actual_started_at) : 0;
  const delivery = tick?.delivery?.state || show.delivery_state;
  const viewers = tick?.viewers ?? 0;
  const savedPrompts = SHOW_PROMPTS.filter((p) => isVersus || !p.versusOnly).slice(0, 4);
  const names = { a: show.artist?.display_name || 'Artist A', b: show.artist_b?.display_name || 'Artist B' };
  const promptReady = prompt.body.trim() && prompt.options.filter((o) => o.trim()).length >= 2;

  const picture = (
    <Section id="picture" extra={live ? <span className="v-board-pill" data-tone={linkState === 'live' ? 'ok' : 'warn'} role="status">{linkState === 'live' ? `${cameras.length} ${cameras.length === 1 ? 'camera' : 'cameras'} sending` : linkState === 'connecting' ? 'Connecting to the show' : 'Reconnecting to the show'}</span> : null}>
      {live ? (
        <>
          <div className="v-board-windows">
            <div className="v-col" style={{ gap: 6, minWidth: 0 }}>
              <span className="v-board-label">VIEWERS SEE</span>
              <StageBox testid="board-program" tone="air" cameras={cameras} transition={program.transition} landscape={landscape}
                layers={isGroup
                  ? stageFor({ cameras: roomCameras, mode: 'group', view: group.stage?.view || 'conversation', orientation: show.orientation }).map((l) => ({ identity: l.camera.identity, role: l.role, rect: l.rect, look: lookOf(l.camera.identity) }))
                  : isVersus
                  ? stageFor({ cameras: roomCameras, mode: 'versus', view: versusView, cut: program.cut, slot, orientation: show.orientation }).map((l) => ({ identity: l.camera.identity, role: l.role, rect: l.rect, look: lookOf(l.camera.identity) }))
                  : onAirCam ? [{ identity: onAirCam.identity, role: 'full', rect: WHOLE, look: lookOf(onAirCam.identity) }] : []} />
              <strong style={{ fontSize: 14 }} data-testid="board-on-air">{isGroup ? onAirLine(group.stage) : isVersus ? (versusView === 'conversation' ? 'ON AIR · CONVERSATION' : `ON AIR · ${(names[versusView === 'a_performing' ? 'a' : 'b'] || 'Artist').toUpperCase()} PERFORMING`) : onAirRole ? `ON AIR · ${cameraLabel(onAirRole).toUpperCase()}` : 'NOTHING ON AIR YET'}</strong>
            </div>
            <div className="v-col" style={{ gap: 6, minWidth: 0 }}>
              <span className="v-board-label">PREVIEW</span>
              <StageBox testid="board-preview" tone={changedLook || !previewIsOnAir ? 'next' : 'plain'} cameras={cameras} transition={null} landscape={landscape}
                layers={previewCam ? [{ identity: previewCam.identity, role: 'full', rect: WHOLE, look: trying }] : []} />
              <span style={{ fontSize: 14 }} className="v-ellipsis" data-testid="board-preview-line">
                {previewRole ? `${cameraLabel(previewRole)}${lookIsOn(trying) ? ` · ${LOOK_CHOICES.find((l) => l.key === trying.lut)?.label || trying.lut}` : ''}${changedLook ? ' · not on air yet' : ''}` : 'Pick a camera'}
              </span>
            </div>
          </div>
          <button type="button" className="v-board-take" onClick={() => take()} disabled={!previewRole || Boolean(busy) || (previewIsOnAir && !changedLook) || (isVersus && slot !== 'a')} data-testid="board-take">
            {busy === 'take' ? 'Taking' : previewIsOnAir && !changedLook ? 'On air' : `Take ${previewRole ? cameraLabel(previewRole) : ''}`}
          </button>
          {/* Good cut or bad cut, for the cut on air (Korey, 20 Dec). */}
          {/* Perform, and End performance (Korey, 20 Dec): a song inside the show. A Versus has its own Perform, in Stage. */}
          {live && !isVersus && !isGroup ? <PerformBar program={program} cameras={cameras.length} busy={Boolean(busy)}
            /* The track, and so its saved cuts, is on whichever device is performing. When that is not this computer it cannot know, and does not say no. */
            cueBlocked={publish.elsewhere ? null : cueChoiceBlocked({ cues: cueList.length, trackLoaded: Boolean(cueSheet) || cueList.length > 0 })}
            onStart={(direction) => change({ perform: 'start', direction })} onEnd={() => change({ perform: 'end' })} /> : null}
          {live && program.perf.on ? <CutThumbs showId={showId} accessToken={accessToken} cutSeq={program.cutSeq || 0} onError={say} /> : null}
          <div className="v-col" style={{ gap: 6 }}>
            <span className="v-board-label">CAMERAS</span>
            <div className="v-board-feeds" data-testid="board-feeds">
              {cameras.map((cam, i) => (
                <FeedTile key={cam.identity} camera={cam} role={roleOf(cam.identity)} number={layout === 'wide' ? i + 1 : null} landscape={landscape} air={onAirCam?.identity === cam.identity} picked={previewCam?.identity === cam.identity}
                  onPick={() => setPicked(cam.identity)} onTake={() => take(cam, false)} />
              ))}
              {!cameras.length ? <span className="v-muted" style={{ fontSize: 15, padding: '8px 0' }}>{linkState === 'live' ? 'No camera is sending yet. Yours appears here a moment after the show starts.' : 'Connecting to the show'}</span> : null}
            </div>
            {layout === 'wide' ? <span className="v-muted" style={{ fontSize: 13 }}>Click a camera to line it up, double-click to take it. Keys: 1, 2, 3 line a camera up, Enter takes it, A switches Auto and Manual.</span> : null}
          </div>
        </>
      ) : (
        <div className="v-board-before" data-testid="board-before">
          <div className="v-board-stage" data-tone="plain" style={{ aspectRatio: landscape ? '16 / 9' : '9 / 16', maxWidth: landscape ? 480 : 240 }}>
            <video ref={previewRef} muted playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} aria-label="Your camera, before the show" />
          </div>
          <div className="v-col" style={{ gap: 10, flex: 1, minWidth: 220 }}>
            <div role="timer" aria-label={untilSlot > 0 ? `${clock(untilSlot)} until your show starts` : 'Starting'} className="v-col" style={{ gap: 2 }}>
              <span style={{ fontSize: 48, fontWeight: 700, lineHeight: 1 }}>{untilSlot > 0 ? clock(untilSlot) : '0:00'}</span>
              <span style={{ fontSize: 16 }}>{untilSlot > 0 ? 'until your show starts' : goingLive ? 'Going live' : 'Starting'}</span>
            </div>
            <span className="v-muted" style={{ fontSize: 14 }}>Your show starts on its own at zero. Every camera and the windows that show what viewers see appear here when it does.</span>
            {slot === 'a' && inWindow && untilSlot > 0 ? <button type="button" className="v-btn v-btn-teal" onClick={goLive} disabled={goingLive} data-testid="go-live-now" style={{ alignSelf: 'flex-start' }}>{goingLive ? 'Going live' : 'Go live now'}</button> : null}
            {!inWindow ? <span className="v-muted" style={{ fontSize: 14 }}>You can go live from 30 minutes before your slot.</span> : null}
            <span className="v-muted" style={{ fontSize: 14 }}>{data.lastKitCheck?.length ? 'Kit Check is saved for this show.' : <a className="v-kit-link" href={`/artist/kit-check?show=${showId}`}>Run Kit Check first</a>}</span>
          </div>
        </div>
      )}
      {said ? <div role="status" style={{ color: 'var(--orange)', fontSize: 15 }} data-testid="board-said">{said}</div> : null}
    </Section>
  );

  const myView = slot === 'a' ? 'a_performing' : 'b_performing';
  const onStage = versusView === myView;
  const askedByMe = pending && pending.from_slot === slot;
  const askedOfMe = pending && pending.to_slot === slot;
  const groupStageSection = isGroup ? (
    <Section id="stage">
      <GroupStage stage={group.stage} inRoom={groupInRoom} live={live} busy={group.busy} onPerform={group.perform} onTalk={group.talk} onSound={group.setSound} say={say} />
      {live ? <GroupVoices voices={voices} mySeat={slot} view={group.stage?.view || 'conversation'} sound={group.stage?.sound || 'performer'} /> : null}
    </Section>
  ) : null;
  const stageSection = isGroup ? groupStageSection : isVersus ? (
    <Section id="stage">
      <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }} data-testid="versus-controls">
        <button type="button" className="v-board-choice" aria-pressed={versusView === 'conversation'} onClick={() => versus('conversation')} data-testid="conversation"><strong>Conversation</strong><span>Both of you, side by side</span></button>
        {askedByMe
          ? <span className="v-board-choice" data-tone="asking" data-testid="asking"><strong>Asking {names[pending.to_slot] || 'them'}</strong><span>Waiting for a reply</span></span>
          : <button type="button" className="v-board-choice" aria-pressed={onStage} onClick={() => versus('perform')} data-testid="perform"><strong>Perform</strong><span>{onStage ? 'You are on the main stage' : 'You take the main stage'}</span></button>}
      </div>
      {askedOfMe ? (
        <div className="v-board-open-prompt" role="alert" data-testid="stage-request">
          <span className="v-col" style={{ gap: 2, flex: '1 1 220px', minWidth: 0 }}><span className="v-board-label">STAGE REQUEST</span><strong style={{ fontSize: 16 }}>{names[pending.from_slot] || 'The other artist'} wants to perform</strong><span className="v-muted" style={{ fontSize: 13 }}>If you hand over, the screen switches to them and you move to the small window.</span></span>
          <button type="button" className="v-btn v-btn-teal" onClick={() => answerRequest('handover')} data-testid="handover">Hand over the stage</button>
          <button type="button" className="v-btn v-btn-ghost-light" onClick={() => answerRequest('not_yet')} data-testid="not-yet">Not yet</button>
        </div>
      ) : null}
      <span className="v-muted" style={{ fontSize: 13 }}>In a Versus the two of you choose the view, so the director does not cut between you. {slot === 'a' ? 'Your own cameras are yours to take.' : 'Cuts between cameras are the first artist\'s to make.'}</span>
    </Section>
  ) : null;

  const directionSection = (
    <Section id="direction" extra={<span className="v-muted" style={{ fontSize: 13 }} role="status">{directionSave === 'saving' ? 'Saving' : directionSave === 'saved' ? 'Saved' : directionSave === 'error' ? 'Not saved' : ''}</span>}>
      <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div className="v-board-seg" role="group" aria-label="Who is cutting">
          <button type="button" aria-pressed={(program.perf.on || isVersus) && program.mode !== 'manual'} disabled={!program.perf.on && !isVersus} onClick={() => change({ mode: 'auto' })} data-testid="board-auto">Auto</button>
          <button type="button" aria-pressed={(program.perf.on || isVersus) && program.mode === 'manual'} disabled={!program.perf.on && !isVersus} onClick={() => change({ mode: 'manual' })} data-testid="board-manual">Manual</button>
        </div>
        <span style={{ fontSize: 14, flex: '1 1 200px' }} data-testid="board-director-line">{isGroup ? 'In a group show each artist is one picture, and you choose who performs in Stage. The director does not cut.' : directorLine(program, { cameras: live ? cameras.length : 2 })}</span>
      </div>
      {direction ? (
        <>
          <div className="v-col" style={{ gap: 6 }}>
            <span className="v-board-label">PACE</span>
            <div className="v-board-chips">{PACES.map((p) => <button key={p} type="button" className="v-board-chip" aria-pressed={direction.pace === p} onClick={() => changeDirection((d) => ({ ...d, pace: p }))} data-testid={`board-pace-${p}`}>{PACE_LABEL[p]}</button>)}</div>
          </div>
          <div className="v-col" style={{ gap: 6 }}>
            <span className="v-board-label">MOVES THE DIRECTOR MAY USE</span>
            <div className="v-board-chips">{TECHNIQUES.map((t) => <button key={t.key} type="button" className="v-board-chip" title={t.hint} aria-pressed={Boolean(direction.techniques[t.key])} onClick={() => changeDirection((d) => ({ ...d, techniques: { ...d.techniques, [t.key]: !d.techniques[t.key] } }))} data-testid={`board-move-${t.key}`}>{t.label}</button>)}</div>
          </div>
        </>
      ) : <Skeleton h={88} />}
      <div className="v-col" style={{ gap: 6 }}>
        <span className="v-board-label">TRANSITION</span>
        <div className="v-board-chips">{TRANSITION_CHOICES.map((t) => <button key={t.key} type="button" className="v-board-chip" aria-pressed={program.transition.type === t.key} onClick={() => change({ transition: { type: t.key } })} data-testid={`board-transition-${t.key}`}>{t.label}</button>)}</div>
        {program.transition.type !== 'cut' ? (
          <label className="v-board-slider">
            <span>How long</span>
            <input type="range" min="100" max={MAX_TRANSITION_MS} step="50" value={program.transition.durationMs || TRANSITIONS[program.transition.type].durationMs} onChange={(e) => change({ transition: { type: program.transition.type, durationMs: Number(e.target.value) } })} data-testid="board-transition-length" />
            <output>{((program.transition.durationMs || 0) / 1000).toFixed(2)} s</output>
          </label>
        ) : null}
      </div>
    </Section>
  );

  const colourSection = (
    <Section id="colour">
      <span className="v-board-label">{previewRole ? `LOOK ON ${cameraLabel(previewRole).toUpperCase()}` : 'LOOK ON THE WHOLE SHOW'}</span>
      <div className="v-board-chips">
        {LOOK_CHOICES.map((l) => <button key={l.key} type="button" className="v-board-chip" title={l.note} aria-pressed={trying.lut === l.key} onClick={() => setDraft({ lut: l.key, strength: l.key === 'none' ? 1 : trying.strength || 1 })} data-testid={`board-look-${l.key}`}>{l.label}</button>)}
      </div>
      {lookIsOn(trying) ? (
        <label className="v-board-slider">
          <span>How much</span>
          <input type="range" min="10" max="100" step="5" value={Math.round((trying.strength || 1) * 100)} onChange={(e) => setDraft({ lut: trying.lut, strength: Number(e.target.value) / 100 })} data-testid="board-strength" />
          <output>{Math.round((trying.strength || 1) * 100)}%</output>
        </label>
      ) : null}
      <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="v-btn v-btn-teal" onClick={() => applyLook(false)} disabled={!previewRole || !changedLook || Boolean(busy)} data-testid="board-use-look">{busy === 'look' ? 'Sending' : previewRole ? `Use on ${cameraLabel(previewRole)}` : 'Use this look'}</button>
        <button type="button" className="v-btn v-btn-ghost-light" onClick={() => applyLook(true)} disabled={Boolean(busy) || (!draft && !lookIsOn(trying))} data-testid="board-use-look-all">Use on every camera</button>
      </div>
      <span className="v-muted" style={{ fontSize: 13 }}>A look is tried in the preview first. Nothing changes for viewers until you press Use or Take.</span>
    </Section>
  );

  const soundSection = (
    <Section id="sound">
      {nodes ? (
        <div className="v-board-sound" data-testid="board-sound-desk">
          <AudioDeckPanel nodes={nodes} audioContext={audioContext} showEnded={false} showPhase={live ? 'live' : 'soundcheck'} artistAccessToken={accessToken} artistEmail={session?.user?.email || null} sessionTarget={{ showId, slot }} canEditSetList={!live}
            onCueSheetChange={setCueSheet} onBackingPlayerChange={(p) => { trackPlayer.current = p || null; }} onSyncDelayChange={(ms) => { trackDelay.current = Number(ms) || 0; }} />
        </div>
      ) : (
        <span className="v-muted" style={{ fontSize: 15 }} data-testid="board-sound-none">
          {publish.elsewhere ? 'The sound is on the device performing the show. Its sound desk is on that device.' : live ? 'The sound desk opens as soon as this computer has joined the show.' : <>The sound desk opens when the show starts. To set your sound now, <a className="v-kit-link" href={`/artist/kit-check?show=${showId}`}>run Kit Check</a>.</>}
        </span>
      )}
    </Section>
  );

  const promptsSection = (
    <Section id="prompts">
      {tick?.prompt ? (
        <div className="v-board-open-prompt" data-testid="board-open-prompt">
          <span className="v-col" style={{ gap: 2, flex: 1, minWidth: 0 }}><span className="v-board-label">OPEN NOW</span><strong style={{ fontSize: 15 }}>{tick.prompt.body}</strong></span>
          <button type="button" className="v-btn v-btn-ghost-light" onClick={closePrompt} data-testid="board-close-prompt">Close it</button>
        </div>
      ) : null}
      <div className="v-board-chips">{savedPrompts.map((p) => <button key={p.key} type="button" className="v-board-chip" onClick={() => setPrompt({ body: p.body, options: p.options?.length ? [...p.options] : ['', ''], key: p.key })} title={p.body}>{p.body.length > 34 ? `${p.body.slice(0, 32)}…` : p.body}</button>)}</div>
      <label className="v-field">Question<input value={prompt.body} maxLength={280} onChange={(e) => setPrompt((p) => ({ ...p, body: e.target.value, key: undefined }))} placeholder="What should I play next?" data-testid="board-prompt-body" /></label>
      <div className="v-board-options">
        {prompt.options.map((o, i) => <label key={i} className="v-field">Option {i + 1}<input value={o} maxLength={60} onChange={(e) => setPrompt((p) => ({ ...p, key: undefined, options: p.options.map((x, j) => (j === i ? e.target.value : x)) }))} data-testid={`board-prompt-option-${i}`} /></label>)}
      </div>
      <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {prompt.options.length < 4 ? <button type="button" className="v-btn v-btn-ghost-light" onClick={() => setPrompt((p) => ({ ...p, options: [...p.options, ''] }))}>Add an option</button> : null}
        <button type="button" className="v-btn v-btn-teal" disabled={!promptReady || !live || busy === 'prompt'} onClick={() => pushPrompt({ body: prompt.body.trim(), options: prompt.options.map((o) => o.trim()).filter(Boolean), key: prompt.key })} data-testid="board-push-prompt">{busy === 'prompt' ? 'Sending' : 'Push to viewers'}</button>
      </div>
      {!live ? <span className="v-muted" style={{ fontSize: 13 }}>A prompt can be pushed once the show is live.</span> : null}
    </Section>
  );

  // ── techniques ──────────────────────────────────────────────
  // Korey, 13 Dec: the techniques belong on the controller, each with
  // its options. They are done by a phone's own lens, so they act on a
  // paired phone: the one lined up in the preview when that is a phone,
  // otherwise the one chosen here, otherwise the first.
  const phoneCameras = rows.filter((r) => r.state === 'connected' && r.kind === 'camera');
  const cutOfRow = (r) => (r.role === 'wide' ? 'main' : r.role);
  const previewIsPhone = Boolean(previewCam && previewCam.identity.startsWith('camfeed-'));
  const techRow = (previewIsPhone ? phoneCameras.find((r) => cutOfRow(r) === previewRole) : null) || phoneCameras.find((r) => r.id === techFor) || phoneCameras[0] || null;
  const chooseTech = (row) => {
    setTechFor(row.id);
    // Line it up in the preview as well, so the move is seen as it happens.
    const cam = cameras.find((c) => c.identity.startsWith('camfeed-') && roleOf(c.identity) === cutOfRow(row));
    if (cam) setPicked(cam.identity);
  };
  const techniquesSection = (
    <Section id="techniques">
      {!phoneCameras.length ? (
        <span className="v-muted" style={{ fontSize: 15 }} data-testid="tech-empty">Techniques are done by a phone's own lens. Add a phone as a camera, under Devices, and its shot sizes, zoom, pan, bop and dolly appear here.</span>
      ) : (
        <>
          <div className="v-board-tech-row">
            <span className="v-board-label">ON WHICH CAMERA</span>
            <div className="v-board-chips" role="group" aria-label="On which camera" data-testid="tech-cameras">
              {phoneCameras.map((r) => <button key={r.id} type="button" className="v-board-chip" aria-pressed={techRow.id === r.id} onClick={() => chooseTech(r)} data-testid={`tech-camera-${r.role}`}>{r.title.replace(' camera', '')}</button>)}
            </div>
          </div>
          <Techniques key={techRow.id} pairing={pairings.list.find((p) => p.id === techRow.id) || { id: techRow.id }} title={techRow.title} accessToken={accessToken} onChanged={loadPairings} onError={say} />
        </>
      )}
    </Section>
  );

  const devicesSection = (
    <Section id="devices" extra={!pairings.degraded ? <button type="button" className="v-btn v-btn-teal" onClick={() => setAdding(true)} disabled={adding} data-testid="board-add-camera"><Plus /> Add camera</button> : null}>
      {adding ? <AddCamera accessToken={accessToken} sendingRoles={connectedRoles(rows)} mainHere={Boolean(publish.elsewhere)} context={live ? 'show' : 'rehearsal'} showId={live ? showId : undefined} room={live ? show.room_name : undefined} slot={slot} onClose={() => { setAdding(false); loadPairings(); }} testid="board-add-panel" /> : null}
      {pairings.state === 'loading' ? <Skeleton h={56} /> : null}
      {pairings.state === 'error' ? <span className="v-muted" style={{ fontSize: 15 }} role="alert">We could not read your paired cameras. The cameras already sending are not affected.</span> : null}
      {pairings.state === 'ready' && !rows.length ? <span className="v-muted" style={{ fontSize: 15 }} data-testid="board-devices-empty">No phone is paired as a camera. Add one and the director has a second angle to cut to.</span> : null}
      {rows.length ? (
        <ul className="v-board-devices" data-testid="board-devices-list">
          {rows.map((row) => (
            <li key={row.id} data-state={row.state} data-testid={`board-device-${row.id}`}>
              <span className="v-board-dot" data-state={row.state} aria-hidden="true" />
              <span className="v-col" style={{ flex: '1 1 180px', gap: 2, minWidth: 0 }}>
                <strong style={{ fontSize: 15 }}>{row.title} <span className="v-board-pill" data-tone={row.state === 'connected' ? 'ok' : row.state === 'away' ? 'warn' : 'plain'}>{STATE_WORD[row.state]}</span></strong>
                <span className="v-muted" style={{ fontSize: 13 }}>{confirm === row.id ? removeLine(row) : row.line}</span>
              </span>
              {confirm === row.id ? (
                <span className="v-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="v-btn v-btn-ghost-light" onClick={() => removeDevice(row.id)} disabled={busy === `remove-${row.id}`}>Yes, remove</button>
                  <button type="button" className="v-btn v-btn-ghost-light" onClick={() => setConfirm(null)}>Keep</button>
                </span>
              ) : <button type="button" className="v-btn v-btn-ghost-light" onClick={() => setConfirm(row.id)} aria-label={`Remove ${row.title}`}>Remove</button>}
              {row.state === 'connected' && row.kind === 'camera' ? <CameraRemote pairing={pairings.list.find((p) => p.id === row.id) || { id: row.id }} accessToken={accessToken} onChanged={loadPairings} onError={say} onTechniques /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <a className="v-kit-link" href="/settings/devices" style={{ fontSize: 14, alignSelf: 'flex-start', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>This computer&apos;s camera and sound card</a>
    </Section>
  );

  const audienceSection = (
    <Section id="audience" extra={<span className="v-board-pill" data-tone="plain" data-testid="board-viewers"><Eye size={14} /> {viewers} watching</span>}>
      <div className="v-board-comments" data-testid="board-comments" aria-live="polite">
        {comments.length ? comments.slice(-30).map((c) => <p key={c.id}><strong>{c.author || 'Viewer'}</strong> {c.body}</p>) : <span className="v-muted" style={{ fontSize: 15 }}>{live ? 'Nobody has said anything yet.' : 'Comments appear here during the show.'}</span>}
      </div>
    </Section>
  );

  return (
    <div className="v-live v-board" data-layout={layout} data-part={part.part} data-testid="studio-board">
      <OfflineBar />
      <header className="v-board-head">
        <div className="v-col" style={{ gap: 2, flex: '1 1 220px', minWidth: 0 }}>
          <h1 className="v-board-show v-ellipsis">{show.title || 'Your show'}</h1>
          <span className="v-muted" style={{ fontSize: 13 }} data-testid="board-part">{part.line}</span>
        </div>
        <span className="v-board-pill" data-tone={live ? 'air' : 'plain'} data-testid="board-live">{live ? `LIVE · ${clock(elapsed)}` : 'NOT LIVE YET'}</span>
        {live ? <span className="v-board-pill" data-tone={delivery === 'ok' ? 'ok' : 'warn'} data-testid="delivery-state">{delivery === 'ok' ? 'DELIVERING' : delivery === 'reconnecting' ? 'RECONNECTING' : 'STARTING'}</span> : null}
        {live && slot === 'a' ? (
          <button type="button" className="v-board-end" onMouseDown={holdStart} onMouseUp={holdEnd} onMouseLeave={holdEnd} onTouchStart={holdStart} onTouchEnd={holdEnd} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) holdStart(); }} onKeyUp={holdEnd} disabled={ending} data-testid="end-show" aria-label="End show. Press and hold.">
            <i style={{ width: `${holdPct}%` }} aria-hidden="true" /><span>{ending ? 'Ending' : 'Hold to end show'}</span>
          </button>
        ) : !live ? <a className="v-btn v-btn-ghost-light" href="/profile">Leave</a> : null}
      </header>
      {/* On its own line, under the header: a line that appears beside
          End show would move the button out from under a finger that is
          holding it. */}
      {live && (publish.elsewhere || canRetry(publish.phase)) ? (
        <div className="v-board-status" role="status" data-testid="publish-status" data-phase={publish.phase}>
          <span style={{ flex: '1 1 220px', fontSize: 14 }}>{publish.elsewhere ? 'Your show is being performed on another device.' : describePublishing(publish.phase, { error: publish.error })}</span>
          {publish.elsewhere ? <button type="button" className="v-btn v-btn-ghost-light" onClick={publish.takeOver} data-testid="publish-takeover">Perform from this computer</button>
            : <button type="button" className="v-btn v-btn-ghost-light" onClick={publish.retry} data-testid="publish-retry">Try again</button>}
        </div>
      ) : null}
      {notice ? <div className="v-error" role="alert"><span>{notice}</span><button type="button" className="v-btn v-btn-ghost-light" onClick={() => setNotice(null)}>Dismiss</button></div> : null}
      {layout === 'stacked' ? (
        <nav className="v-board-jump" aria-label="Sections of the board">
          {sectionsFor({ versus: isVersus || isGroup }).map((s) => <a key={s.key} href={`#board-${s.key}`} className="v-board-chip">{s.title}</a>)}
        </nav>
      ) : null}
      <div className="v-board-grid">
        <div className="v-board-col" data-col="picture">{picture}{layout === 'wide' ? audienceSection : null}</div>
        <div className="v-board-col" data-col="desk">{stageSection}{directionSection}{techniquesSection}{colourSection}{soundSection}{promptsSection}{devicesSection}{layout === 'wide' ? null : audienceSection}</div>
      </div>
    </div>
  );
}
