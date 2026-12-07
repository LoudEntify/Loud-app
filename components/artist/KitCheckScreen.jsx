'use client';
// components/artist/KitCheckScreen.jsx — Kit Check in the browser: the
// rehearsal, as the phone's six steps. Nothing streams.
//
// Korey, 7 Dec 2026: "Kit check does not include the backing track,
// earphone calibration and other full mobile app kit check settings that
// we have on the mobile app. The web app should include this." And the
// same morning: "Institute the kit check, full settings, ability to
// choose sound card and camera from web browser, everything."
//
// Until now this screen was one list of six rows over a small picture.
// It is now the walk the phone has had since 1 Dec
// (native/app/artist/kit-check.js), decided by the same file
// (lib/kitSteps.js), so the two cannot reach different verdicts:
//
//   1 Camera        which camera on this computer, and the three frames
//   2 More cameras  the cameras that are sending, Add, Remove
//   3 Microphone    which microphone or sound card, and its level
//   4 Track         earphones, the output, and the sound desk: the
//                   backing track, the headphone delay check, the vocal
//                   chain, Hear yourself, cues, the set list
//   5 This computer connection, power, Do Not Disturb
//   6 Ready         the summary, Looks good, Save this setup, the console
//
// THIS file owns the things there must be exactly one of: the camera,
// the sound chain, the rehearsal room, the measurements, what is saved.
// The steps are views of them, so going back a step restarts nothing.
//
// The sound is the show's own. Step 3 builds the artist's vocal chain
// (lib/audioProcessing.js) and hands it to lib/audioHost.js, and step 4
// is the pilot's audio deck on that chain: the only working version of
// those capabilities on the web, and the one the console opens during a
// show. Going live from here carries the same chain into the show
// (lib/artistPublish.js), so the track that was cued and the sound that
// was checked are what viewers get.
//
// What a browser can and cannot measure is said, not guessed:
//   connection  real: three timed round trips, then a timed upload.
//   power       real where the browser has a battery reading; otherwise
//               it says it cannot tell.
//   camera      the picture staying up for two minutes.
//   microphone  real: the level of the raw input.
//   earphones   the artist's answer, plus a real measurement when they
//               run the delay check on the sound desk.
//   Do Not      the artist's answer. A browser is not told.
//   Disturb
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { api } from '../../lib/viewerApi';
import { composeLayout, renderFrame } from '../../lib/pipeline/compositor';
import { track } from '../../lib/telemetry';
import { Skeleton, ErrorState } from '../viewer/States';
import { Back, Check, Warn, Clock, Plus } from '../viewer/Icons';
import { isLivePairing } from '../../lib/pairingLiveness.js';
import { describeLevel, micWatchStep, newMicWatch } from '../../lib/audio/meter.js';
import {
  KIT_STEPS, stepIndex, nextStep, previousStep, isFirstStep, isLastStep, stepLabel, progressSegments,
  kitStepStates, summaryRows, goLiveVerdict, goLiveLine, sendingTiles,
} from '../../lib/kitSteps.js';
import { roleOfIdentity } from '../../lib/player/liveRoomRules';
import { cameraTitle } from '../../lib/cameraLink.js';
import {
  readChoice, writeChoice, groupDevices, deviceLabel, pickDevice, deviceConstraint, canChooseOutput,
  WEB_SETUPS_KEY, normaliseWebSetups, addWebSetup, removeWebSetup, webSetupName, describeWebSetup,
} from '../../lib/deviceChoice.js';
import { createPilotAudioTrack, tuneMonitorEnabled, applyChainSettings } from '../../lib/audioProcessing';
import { ensureAudioGraph, releaseAudioHost, audioHostActive, getAudioHost, getAudioHostVersion, subscribeAudioHost, setHostChain } from '../../lib/audioHost';
import { tuneNewChain } from '../../lib/audio/savedChain.js';
import AudioDeckPanel from '../AudioDeckPanel';
import AddCamera from './AddCamera';

const HOLD_MS = Number(process.env.NEXT_PUBLIC_KITCHECK_HOLD_MS || 120000); // two minutes; tests shorten it
const CROPS = [['conversation', 'Conversation'], ['performing', 'Performing'], ['corner', 'Corner']];
const MIN_UP_MBPS = 2.5;
const MAX_LATENCY_MS = 1000;
const EARPHONES_KEY = 'loud.kit.earphones.v1';

const START = {
  mic_signal: { status: 'checking', detail: 'Listening for your voice' },
  camera_frames: { status: 'checking', detail: 'Holding frames, 0 of 2 minutes' },
  connection: { status: 'checking', detail: 'Measuring' },
  charging: { status: 'checking', detail: 'Checking the battery' },
  dnd: { status: 'fix', detail: 'A call or a notification could interrupt your show' },
};

const MARK_WORD = { ok: 'Ready', checking: 'Checking', warn: 'Look at this', stop: 'Needed' };
function Mark({ mark }) {
  return <span className="v-mark" data-mark={mark} role="img" aria-label={MARK_WORD[mark] || 'Checking'}>{mark === 'ok' ? <Check /> : mark === 'checking' ? <Clock /> : <Warn />}</span>;
}
function MarkLine({ mark, line, testid }) {
  return <div className="v-row" style={{ gap: 10 }}><Mark mark={mark} /><span style={{ flex: 1 }} aria-live="polite" data-testid={testid}>{line}</span></div>;
}

/** A camera in the rehearsal room, drawn. The track is LiveKit's; it attaches itself to the element. */
function RoomPicture({ videoTrack }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; if (!el || !videoTrack) return undefined; videoTrack.attach(el); return () => { try { videoTrack.detach(el); } catch { /* already gone */ } }; }, [videoTrack]);
  return <video ref={ref} muted playsInline autoPlay style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />;
}

const store = () => (typeof window === 'undefined' ? null : window.localStorage);
const readJson = (key, fallback) => { try { return JSON.parse(store()?.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
const writeJson = (key, value) => { try { store()?.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

export default function KitCheckScreen({ showId = null }) {
  const router = useRouter();
  const { session, profile, loading, accessToken } = useSession();
  const [show, setShow] = useState(showId ? undefined : null);
  const [step, setStep] = useState('camera');
  const [crop, setCrop] = useState('performing');
  const [checks, setChecks] = useState(START);
  const setCheck = useCallback((k, v) => setChecks((c) => ({ ...c, [k]: v })), []);
  const [saved, setSaved] = useState(false);
  const [goingLive, setGoingLive] = useState(false);
  const [tick, setTick] = useState(0);
  const leavingForShow = useRef(false);

  useEffect(() => { if (!loading && !session) router.replace('/signup?trigger=perform'); }, [loading, session, router]);
  useEffect(() => { if (showId && accessToken) api(`/api/artist/shows/${showId}/console`, { accessToken }).then((r) => setShow(r.ok ? r.data.show : null)); }, [showId, accessToken]);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, []);

  // ── which devices ────────────────────────────────────────────
  const [choice, setChoice] = useState({ cameraId: null, micId: null, outputId: null });
  const [devices, setDevices] = useState({ cameras: [], mics: [], outputs: [] });
  useEffect(() => { setChoice(readChoice(store())); }, []);
  const choose = useCallback((change) => setChoice(writeChoice(store(), change)), []);
  const listDevices = useCallback(async () => {
    try { setDevices(groupDevices(await navigator.mediaDevices.enumerateDevices())); } catch { /* the lists stay as they were */ }
  }, []);
  useEffect(() => {
    listDevices();
    // A camera or an interface plugged in while this page is open appears in the lists.
    navigator.mediaDevices?.addEventListener?.('devicechange', listDevices);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', listDevices);
  }, [listDevices]);

  // ── 1. this computer's camera ────────────────────────────────
  const [stream, setStream] = useState(null);
  const [picture, setPicture] = useState('starting');   // 'starting' | 'live' | 'blocked' | 'failed'
  const [pictureError, setPictureError] = useState(null);
  const [cameraTry, setCameraTry] = useState(0);
  const videoRef = useRef(null); const canvasRef = useRef(null);
  const framesRef = useRef({ count: 0, last: 0, startedAt: null, stalls: 0 });
  useEffect(() => {
    let s; let gone = false;
    (async () => {
      setPicture('starting'); setPictureError(null);
      const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
      try {
        try { s = await navigator.mediaDevices.getUserMedia({ video: { ...size, ...deviceConstraint(choice.cameraId) } }); }
        catch (e) {
          // The chosen camera is unplugged: use what is there and say so.
          if (!choice.cameraId || (e?.name !== 'OverconstrainedError' && e?.name !== 'NotFoundError')) throw e;
          s = await navigator.mediaDevices.getUserMedia({ video: { ...size, facingMode: 'user' } });
          setPictureError('Your chosen camera is not plugged in, so this is another one.');
        }
        if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
        setStream(s);
        if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
        s.getVideoTracks()[0]?.addEventListener('ended', () => { setPicture('failed'); setPictureError('Your camera stopped. Check it is plugged in, then try again.'); });
        setPicture('live');
        listDevices();   // names are only given once a permission has been
      } catch (e) {
        if (gone) return;
        const blocked = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
        setPicture(blocked ? 'blocked' : 'failed');
        setPictureError(blocked ? null : 'Your camera did not start. Check nothing else is using it, then try again.');
        setCheck('camera_frames', { status: 'fix', detail: blocked ? 'Allow camera access to check it' : 'The camera did not start' });
      }
    })();
    return () => { gone = true; if (s) s.getTracks().forEach((t) => t.stop()); setStream(null); };
  }, [choice.cameraId, cameraTry, listDevices, setCheck]);

  // frames keep arriving: the watchdog, and the picture drawn in the chosen frame
  const drawCrop = useCallback(() => {
    const c = canvasRef.current, v = videoRef.current; if (!c || !v || v.readyState < 2) return;
    const ctx = c.getContext('2d'); const w = c.width, h = c.height;
    const layout = crop === 'conversation' ? composeLayout({ mode: 'versus', view: 'conversation', w, h }) : crop === 'corner' ? composeLayout({ mode: 'versus', view: 'b_performing', w, h }) : composeLayout({ mode: 'solo', w, h });
    renderFrame(ctx, layout, { sources: { a: v }, names: { a: 'You', b: 'Them' } });
    ctx.strokeStyle = 'rgba(253,255,252,0.35)'; ctx.setLineDash([6, 6]);
    const r = layout.layers.find((l) => l.slot === 'a').rect;
    ctx.strokeRect(r.x + r.w * 0.15, r.y + r.h * 0.08, r.w * 0.7, r.h * 0.5);
    ctx.beginPath(); ctx.moveTo(r.x + r.w / 2, r.y); ctx.lineTo(r.x + r.w / 2, r.y + r.h); ctx.stroke(); ctx.setLineDash([]);
  }, [crop]);
  useEffect(() => {
    if (!stream) return undefined;
    const v = videoRef.current; const f = framesRef.current;
    if (f.stream !== stream) { f.stream = stream; f.count = 0; f.stalls = 0; f.startedAt = Date.now(); }
    f.last = Date.now();
    let raf; let lastTime = -1; let lastSaid = '';
    const loop = () => {
      if (v && v.currentTime !== lastTime && v.readyState >= 2) { lastTime = v.currentTime; f.count += 1; f.last = Date.now(); }
      if (Date.now() - f.last > 1500) { f.stalls += 1; f.last = Date.now(); }
      const held = Date.now() - f.startedAt;
      const next = f.stalls >= 2 ? { status: 'fix', detail: `Frames stalled ${f.stalls} times. Try another camera.` }
        : held >= HOLD_MS && f.count > 10 ? { status: 'ready', detail: `Held frames for ${Math.round(HOLD_MS / 60000) || 1} minute${HOLD_MS >= 120000 ? 's' : ''}` }
        : { status: 'checking', detail: `Holding frames, ${Math.min(Math.round(held / 1000), Math.round(HOLD_MS / 1000))} of ${Math.round(HOLD_MS / 1000)} s` };
      if (next.detail !== lastSaid) { lastSaid = next.detail; setCheck('camera_frames', next); }
      drawCrop();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [stream, drawCrop, setCheck]);

  // ── 3. the microphone, and the show's own sound chain ────────
  const [graph, setGraph] = useState(null);             // { nodes, audioContext }
  const [micProblem, setMicProblem] = useState(null);
  const [micTry, setMicTry] = useState(0);
  const [level, setLevel] = useState(0);
  const builtWith = useRef(undefined);
  const tokenRef = useRef(accessToken); tokenRef.current = accessToken;
  const watchRef = useRef(newMicWatch());
  useEffect(() => {
    let gone = false;
    (async () => {
      setMicProblem(null);
      try {
        // A different microphone is a different chain. The old one is
        // closed first: two open microphones is the fault lib/audioHost.js
        // was written to prevent.
        // The settings on the old chain come across to the new one, so a
        // knob the artist has just moved is not put back by a change of
        // microphone.
        let carry = null;
        if (audioHostActive() && builtWith.current !== undefined && builtWith.current !== choice.micId) { carry = getAudioHost().chain; releaseAudioHost('a different microphone was chosen'); }
        const host = await ensureAudioGraph(() => createPilotAudioTrack({ deviceId: choice.micId }));
        builtWith.current = choice.micId;
        // Tuned to what the artist saved in Settings, Audio, on the phone
        // or here (lib/audio/savedChain.js). Not waited for: the level
        // bar and the desk work at the preset until it arrives.
        tuneNewChain({ accessToken: tokenRef.current, carry, getHost: getAudioHost, setHostChain, apply: applyChainSettings });
        if (gone) return;
        if (host.audioContext?.state === 'suspended') host.audioContext.resume().catch(() => {});
        setGraph({ nodes: host.nodes, audioContext: host.audioContext });
        listDevices();
      } catch (e) {
        if (gone) return;
        const blocked = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
        setGraph(null);
        setMicProblem(blocked ? 'blocked' : 'failed');
        setCheck('mic_signal', { status: 'fix', detail: blocked ? 'Allow microphone access to check it' : 'No microphone found' });
      }
    })();
    return () => { gone = true; };
  }, [choice.micId, micTry, listDevices, setCheck]);
  // The level of the RAW input (docs/CLAUDE.md section 5: watch the mic on
  // the raw input), and the verdict from micWatchStep(), which the phone
  // also runs, so one voice cannot pass here and fail there.
  useEffect(() => {
    const an = graph?.nodes?.inputAnalyser; if (!an) return undefined;
    const buf = new Float32Array(an.fftSize);
    const iv = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0; let peak = 0;
      for (let i = 0; i < buf.length; i += 1) { sum += buf[i] * buf[i]; const m = Math.abs(buf[i]); if (m > peak) peak = m; }
      const rms = Math.sqrt(sum / buf.length);
      setLevel(rms);
      const before = watchRef.current;
      const next = micWatchStep(before, { level: describeLevel({ peak, rms }), nowMs: Date.now() });
      watchRef.current = next;
      if (next.status !== before.status || next.detail !== before.detail) setCheck('mic_signal', { status: next.status, detail: next.detail });
    }, 250);
    return () => clearInterval(iv);
  }, [graph, setCheck]);
  // A browser will not run sound for a page nobody has touched yet (a
  // reload, a link opened in a new tab). The chain is built but asleep,
  // and the meter would read silence from a working microphone. The first
  // click or key press anywhere wakes it.
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    const ctx = graph?.audioContext; if (!ctx) return undefined;
    const read = () => setAsleep(ctx.state === 'suspended');
    const wake = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); };
    read(); ctx.addEventListener?.('statechange', read);
    window.addEventListener('pointerdown', wake); window.addEventListener('keydown', wake);
    return () => { ctx.removeEventListener?.('statechange', read); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake); };
  }, [graph]);
  // The speakers or earphones the sound goes to, where the browser lets a page choose.
  const outputChoosable = canChooseOutput(graph?.audioContext);
  useEffect(() => { if (outputChoosable && choice.outputId) graph.audioContext.setSinkId(choice.outputId).catch(() => {}); }, [outputChoosable, choice.outputId, graph]);
  // Leaving Kit Check for anywhere but the show closes the microphone.
  // Going to the show keeps the chain: it is the artist's checked sound.
  useEffect(() => () => { if (!leavingForShow.current) releaseAudioHost('left kit check'); }, []);

  // Hear yourself, on this step as on the phone's. The same switch the sound desk has.
  const [hearing, setHearing] = useState(false);
  const toggleHearing = () => { if (!graph?.nodes) return; const on = !hearing; try { tuneMonitorEnabled(graph.nodes, on); setHearing(on); } catch { /* the chain is gone */ } };

  // ── 4. track and earphones ───────────────────────────────────
  const hostVersion = useSyncExternalStore(subscribeAudioHost, getAudioHostVersion, () => 0);
  const trackName = useMemo(() => (getAudioHost().trackHash ? (getAudioHost().trackName || 'Your cued track') : null), [hostVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const [earphones, setEarphones] = useState(null);
  const [delayMs, setDelayMs] = useState(null);
  useEffect(() => { const e = readJson(EARPHONES_KEY, null); if (e === 'wired' || e === 'bluetooth') setEarphones(e); }, []);
  const chooseEarphones = (e) => { setEarphones(e); writeJson(EARPHONES_KEY, e); };

  // ── 2. the cameras that are sending ──────────────────────────
  const [pairings, setPairings] = useState([]);
  const [adding, setAdding] = useState(false);
  const [remote, setRemote] = useState([]);              // cameras in the rehearsal room: { identity, role, videoTrack }
  const [roomState, setRoomState] = useState('off');     // 'off' | 'connecting' | 'on'
  const readPairings = useCallback(() => {
    if (!accessToken) return;
    api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'list' } }).then((r) => setPairings(r.ok ? (r.data?.pairings || []) : []));
  }, [accessToken]);
  useEffect(() => {
    readPairings();
    if (step !== 'cameras' && !adding) return undefined;
    const t = setInterval(readPairings, 4000);
    return () => clearInterval(t);
  }, [readPairings, step, adding]);
  // The rehearsal room, to SEE the added cameras. This computer sends
  // nothing into it: its own picture is the preview on the left. If the
  // room cannot be reached the step still works from the list of paired
  // devices, without their pictures.
  useEffect(() => {
    if (!accessToken) return undefined;
    let room = null; let gone = false;
    (async () => {
      setRoomState('connecting');
      const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'start' } }).catch(() => null);
      if (gone || !r?.ok || !r.data?.token || !r.data?.url) { if (!gone) setRoomState('off'); return; }
      try {
        const { Room, RoomEvent, Track } = await import('livekit-client');
        room = new Room({ adaptiveStream: true });
        const read = () => {
          const list = [];
          room.remoteParticipants.forEach((p) => { p.trackPublications.forEach((pub) => { if (pub.source === Track.Source.Camera && pub.videoTrack) list.push({ identity: p.identity, role: roleOfIdentity(p.identity), videoTrack: pub.videoTrack }); }); });
          if (!gone) setRemote(list);
        };
        for (const ev of [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.ParticipantDisconnected, RoomEvent.ParticipantConnected]) room.on(ev, read);
        room.on(RoomEvent.Disconnected, () => { if (!gone) { setRemote([]); setRoomState('off'); } });
        await room.connect(r.data.url, r.data.token);
        if (gone) { room.disconnect(); return; }
        setRoomState('on'); read();
      } catch { if (!gone) setRoomState('off'); }
    })();
    return () => { gone = true; try { room?.disconnect(); } catch { /* never connected */ } };
  }, [accessToken]);

  const livePairings = useMemo(() => pairings.filter((p) => p && p.pairedAt && isLivePairing(p)), [pairings, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // With the room: the cameras whose pictures are arriving. Without it:
  // the devices the server says are connected, named the same way.
  const tiles = useMemo(() => {
    if (roomState === 'on') return sendingTiles({ cameras: remote, ownLive: picture === 'live', deviceWord: 'computer' }).map((t) => ({ ...t, videoTrack: t.camera?.videoTrack || null }));
    const own = picture === 'live' ? [{ key: 'own', own: true, title: 'This computer', sub: 'Main' }] : [];
    return [...own, ...livePairings.map((p, i) => ({ key: `pairing-${p.id}`, own: false, title: `Camera ${own.length + i + 1}`, sub: cameraTitle(p.role).replace(' camera', ''), role: p.role, videoTrack: null }))];
  }, [roomState, remote, picture, livePairings]);
  const camerasReady = tiles.length;
  const sendingRoles = useMemo(() => livePairings.map((p) => p.role).filter((r) => r && r !== 'main' && r !== 'wide'), [livePairings]);
  const pairingFor = (tile) => livePairings.find((p) => (tile.role || tile.camera?.role) && p.role === (tile.role || tile.camera?.role)) || null;
  const [removing, setRemoving] = useState(null);
  const removeCamera = async (tile) => {
    const p = pairingFor(tile); if (!p) return;
    setRemoving(tile.key);
    await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'revoke', id: p.id } }).catch(() => null);
    setRemoving(null); readPairings();
  };

  // ── 5. this computer ─────────────────────────────────────────
  const measureConnection = useCallback(async () => {
    if (!accessToken) return;
    setCheck('connection', { status: 'checking', detail: 'Measuring' });
    try {
      // Best of three round trips: a single cold request says more about the server than the link.
      let ms = Infinity;
      for (let i = 0; i < 3; i += 1) { const t = performance.now(); await fetch('/api/build-info', { cache: 'no-store' }); ms = Math.min(ms, Math.round(performance.now() - t)); }
      // Upload matters more than download for a stream, and the browser's
      // own estimate is unreliable, so a real 400 KB upload is timed.
      const t1 = performance.now();
      const probe = await fetch('/api/artist/net-probe', { method: 'POST', body: new Uint8Array(400 * 1024), headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${accessToken}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const upMs = Math.max(1, performance.now() - t1);
      const upMbps = probe?.bytes ? Math.round(((probe.bytes * 8) / upMs / 1000) * 10) / 10 : null;
      const ok = ms < MAX_LATENCY_MS && (upMbps == null || upMbps >= MIN_UP_MBPS);
      setCheck('connection', ok ? { status: 'ready', detail: `Strong enough to stream (${ms} ms${upMbps ? `, ${upMbps} Mb/s up` : ''})` } : { status: 'fix', detail: `Slow right now (${ms} ms${upMbps != null ? `, ${upMbps} Mb/s up` : ''}). Move closer to the router or use a cable.` });
    } catch { setCheck('connection', { status: 'fix', detail: 'No connection' }); }
  }, [accessToken, setCheck]);
  useEffect(() => { measureConnection(); }, [measureConnection]);
  useEffect(() => {
    let battery = null; let upd = null;
    (async () => {
      try {
        battery = await navigator.getBattery?.();
        if (!battery) { setCheck('charging', { status: 'skipped', detail: 'This browser cannot read the battery. Plug every device in.' }); return; }
        upd = () => setCheck('charging', battery.charging ? { status: 'ready', detail: 'Plugged in' } : { status: 'fix', detail: `On battery (${Math.round(battery.level * 100)}%). Plug in before the show.` });
        upd(); battery.addEventListener('chargingchange', upd);
      } catch { setCheck('charging', { status: 'skipped', detail: 'This browser cannot read the battery. Plug every device in.' }); }
    })();
    return () => { if (battery && upd) battery.removeEventListener('chargingchange', upd); };
  }, [setCheck]);

  // ── what each step has earned ────────────────────────────────
  const states = useMemo(() => kitStepStates({ picture, pictureError, camerasReady, checks, hasTrack: Boolean(trackName), headphones: earphones, delayMs }), [picture, pictureError, camerasReady, checks, trackName, earphones, delayMs]);
  const verdict = goLiveVerdict(states);
  const headphonesItem = states.track.mark === 'ok' ? { status: 'ready', detail: earphones ? `${earphones === 'wired' ? 'Wired' : 'Bluetooth'}. ${states.track.line}` : states.track.line } : earphones ? { status: 'fix', detail: states.track.line } : { status: 'skipped', detail: 'Not told which earphones' };
  const save = useCallback(async () => {
    if (!accessToken) return;
    const items = [...Object.keys(START).map((k) => ({ item: k, status: checks[k].status, detail: checks[k].detail })), { item: 'headphones', ...headphonesItem }];
    await api(`/api/artist/shows/${showId || 'none'}/kit-check`, { method: 'POST', accessToken, body: { items } });
    setSaved(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, checks, showId, headphonesItem.status, headphonesItem.detail]);

  // Saved setups, on this browser: which devices, which earphones
  // (lib/deviceChoice.js says why they are not on the account).
  const [setups, setSetups] = useState([]);
  useEffect(() => { setSetups(normaliseWebSetups(readJson(WEB_SETUPS_KEY, []))); }, []);
  const saveSetup = () => {
    const now = Date.now();
    const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `s-${now}`;
    const label = (pick, i = 0) => (pick.device ? deviceLabel(pick.device, i) : null);
    const next = addWebSetup(setups, { id, name: webSetupName(now), savedAt: now, ...choice, cameraLabel: label(pickDevice(devices.cameras, choice.cameraId)), micLabel: label(pickDevice(devices.mics, choice.micId)), outputLabel: label(pickDevice(devices.outputs, choice.outputId)), earphones });
    setSetups(next); writeJson(WEB_SETUPS_KEY, next);
  };
  const applySetup = (s) => { choose({ cameraId: s.cameraId, micId: s.micId, outputId: s.outputId }); if (s.earphones) chooseEarphones(s.earphones); };
  const dropSetup = (id) => { const next = removeWebSetup(setups, id); setSetups(next); writeJson(WEB_SETUPS_KEY, next); };

  // At slot time, stay here and you go live on your own (PRD 120)
  const slated = show ? Date.parse(show.slated_at) : null;
  const untilSlot = slated ? slated - Date.now() : null;
  useEffect(() => {
    if (!show || goingLive || show.actual_started_at || untilSlot == null || untilSlot > 0) return;
    setGoingLive(true);
    (async () => {
      await save();
      const r = await api(`/api/artist/shows/${show.id}/go-live`, { method: 'POST', accessToken });
      if (r.ok) { track('show.go_live', { from: 'kitcheck' }, { showId: show.id }); leavingForShow.current = true; router.push(`/artist/console/${show.id}`); } else setGoingLive(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, show]);
  const openConsole = (e) => { e.preventDefault(); leavingForShow.current = true; router.push(`/artist/console/${show.id}`); };

  if (loading) return <div className="v-screen" role="status" aria-label="Loading"><Skeleton w={160} h={30} /><Skeleton h={300} /></div>;
  if (profile && profile.role !== 'artist') return <div className="v-screen"><ErrorState title="Kit Check is for artists" retry={false} backHref="/profile" backLabel="Your profile" /></div>;

  const here = states[step];
  const cameraPick = pickDevice(devices.cameras, choice.cameraId);
  const micPick = pickDevice(devices.mics, choice.micId);
  const outPick = pickDevice(devices.outputs, choice.outputId);
  const select = (id, label, list, picked, onPick, testid) => (
    <label className="v-field" htmlFor={id}>{label}
      <select id={id} value={picked.device?.deviceId || ''} onChange={(e) => onPick(e.target.value || null)} disabled={!list.length} data-testid={testid}>
        {list.length ? list.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{deviceLabel(d, i)}</option>) : <option value="">None found yet</option>}
      </select>
    </label>
  );

  return (
    <div className="v-kit" data-testid="kit-check" data-step={step}>
      <header className="v-kit-head">
        <a href={show ? '/dashboard' : '/artist/create'} aria-label="Back" className="v-icon-btn v-btn-ghost-dark"><Back /></a>
        <div className="v-col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
          <h1 className="v-h1" style={{ fontSize: 28 }}>Kit check</h1>
          <span className="v-muted" style={{ fontSize: 14 }}>Rehearsal. Nothing is streaming.{show ? ` · ${show.title}` : ''}</span>
        </div>
        <a className="v-btn v-btn-ghost-dark" href="/settings" data-testid="kit-settings">Settings</a>
      </header>

      <div className="v-kit-stage">
        <div className="v-kit-picture" role="img" aria-label={`Your camera, in the ${crop} frame`}>
          <video ref={videoRef} muted playsInline style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
          <canvas ref={canvasRef} width={540} height={960} style={{ width: '100%', height: '100%', display: 'block' }} data-testid="kit-crop" />
          {picture !== 'live' ? <div className="v-kit-picture-note">{picture === 'blocked' ? 'This browser is not allowed to use your camera.' : picture === 'failed' ? (pictureError || 'Your camera did not start.') : 'Starting your camera'}</div> : null}
          <span className="v-kit-picture-tag">Your camera only</span>
        </div>
        <div className="v-row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'center' }} role="group" aria-label="Frame">
          {CROPS.map(([k, l]) => <button key={k} type="button" className="v-chip v-chip-dark" aria-pressed={crop === k} onClick={() => setCrop(k)}>{l}</button>)}
        </div>
      </div>

      <section className="v-kit-panel" aria-labelledby="kit-step-title">
        <div className="v-kit-progress" aria-hidden="true">{progressSegments(step).map((at, i) => <i key={KIT_STEPS[i].key} data-at={at} />)}</div>
        <div className="v-row" style={{ gap: 10 }}>
          <div className="v-col" style={{ gap: 2, flex: 1 }}>
            <span className="v-kicker" data-testid="kit-step-label">{stepLabel(step)}</span>
            <h2 id="kit-step-title" className="v-h2" style={{ fontSize: 24 }}>{step === 'phone' ? 'This computer' : KIT_STEPS[stepIndex(step)].title}</h2>
          </div>
          {here?.mark ? <Mark mark={here.mark} /> : null}
        </div>

        {step === 'camera' && (
          <div className="v-card-dark v-col v-kit-card" data-testid="kit-step-camera">
            {select('kit-camera', 'Camera', devices.cameras, cameraPick, (id) => choose({ cameraId: id }), 'kit-camera-select')}
            {cameraPick.missing ? <span role="alert" style={{ color: 'var(--orange)' }}>Your chosen camera is not plugged in. Choose another, or plug it back in.</span> : null}
            <MarkLine mark={states.camera.mark} line={states.camera.line} testid="kit-camera-state" />
            <div className="v-row" style={{ gap: 10 }} data-testid="check-camera_frames" data-status={checks.camera_frames.status}>
              <Mark mark={checks.camera_frames.status === 'ready' ? 'ok' : checks.camera_frames.status === 'fix' ? 'warn' : 'checking'} /><span className="v-muted" style={{ flex: 1 }}>{checks.camera_frames.detail}</span>
            </div>
            <span className="v-muted" style={{ fontSize: 14 }}>Conversation, Performing and Corner under the picture show how you sit in each of the three frames viewers see.</span>
            {picture === 'blocked' ? <span style={{ fontSize: 15 }}>Click the camera or padlock icon in the address bar, allow the camera for this site, then try again.</span> : null}
            {picture === 'blocked' || picture === 'failed' ? <button type="button" className="v-btn v-btn-ghost-dark" style={{ alignSelf: 'flex-start' }} onClick={() => setCameraTry((n) => n + 1)} data-testid="kit-camera-retry">Try again</button> : null}
          </div>
        )}

        {step === 'cameras' && (
          <div className="v-card-dark v-col v-kit-card" data-testid="kit-step-cameras">
            <div className="v-kit-tiles" role="list" aria-label="Cameras that are sending" data-testid="kit-cameras">
              {tiles.map((t) => (
                <div key={t.key} role="listitem" className="v-kit-tile" data-testid={`kit-camera-tile-${t.key}`}>
                  <div className="v-kit-tile-picture">
                    {t.videoTrack ? <RoomPicture videoTrack={t.videoTrack} /> : <span className="v-muted" style={{ fontSize: 13, textAlign: 'center', padding: 6 }}>{t.own ? 'The picture on the left' : roomState === 'on' ? 'Connecting' : 'Connected'}</span>}
                  </div>
                  <strong style={{ fontSize: 15 }}>{t.title}</strong>
                  <span className="v-muted" style={{ fontSize: 13 }}>{t.sub}</span>
                  {!t.own && pairingFor(t) ? <button type="button" className="v-btn v-btn-ghost-dark" disabled={removing === t.key} onClick={() => removeCamera(t)} data-testid={`kit-camera-remove-${t.key}`}>{removing === t.key ? 'Removing' : 'Remove'}</button> : null}
                </div>
              ))}
              <button type="button" className="v-kit-tile v-kit-tile-add" aria-expanded={adding} onClick={() => setAdding(true)} data-testid="kit-add-camera"><Plus /><span>Add camera</span></button>
            </div>
            {adding ? <AddCamera accessToken={accessToken} sendingRoles={sendingRoles} onClose={() => setAdding(false)} testid="kit-add-panel" /> : null}
            <MarkLine mark={states.cameras.mark} line={states.cameras.line} testid="kit-cameras-state" />
            <span className="v-muted" style={{ fontSize: 14 }}>A phone added here becomes a camera only. Everything else stays on this computer. Every paired device, connected or not, is listed in <a href="/settings/devices" className="v-kit-link" data-testid="kit-to-devices">Settings, Devices</a>.</span>
          </div>
        )}

        {step === 'mic' && (
          <div className="v-card-dark v-col v-kit-card" data-testid="kit-step-mic">
            {select('kit-mic', 'Microphone or sound card', devices.mics, micPick, (id) => { watchRef.current = newMicWatch(); choose({ micId: id }); }, 'kit-mic-select')}
            {micPick.missing ? <span role="alert" style={{ color: 'var(--orange)' }}>Your chosen microphone is not plugged in, so this is the computer&rsquo;s own.</span> : null}
            <strong>Say a few words</strong>
            {asleep ? <span role="status" style={{ color: 'var(--orange)' }} data-testid="kit-mic-asleep">Click anywhere on this page to start listening. A browser waits for that before it runs sound.</span> : null}
            <div className="v-meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(level * 400))} data-testid="kit-mic-meter"><i style={{ width: `${Math.min(100, Math.round(level * 400))}%` }} /></div>
            <div className="v-row" style={{ gap: 10 }} data-testid="check-mic_signal" data-status={checks.mic_signal.status}><Mark mark={states.mic.mark} /><span style={{ flex: 1 }} aria-live="polite" data-testid="kit-mic-state">{states.mic.line}</span></div>
            {micProblem === 'blocked' ? <span style={{ fontSize: 15 }}>Click the microphone or padlock icon in the address bar, allow the microphone for this site, then try again.</span> : null}
            {micProblem ? <button type="button" className="v-btn v-btn-ghost-dark" style={{ alignSelf: 'flex-start' }} onClick={() => setMicTry((n) => n + 1)} data-testid="kit-mic-retry">Try again</button> : null}
            <div className="v-row" style={{ gap: 12, justifyContent: 'space-between', borderTop: '1px solid var(--v-line)', paddingTop: 12 }}>
              <span className="v-col" style={{ gap: 2, flex: 1 }}><strong>Hear yourself</strong><span className="v-muted" style={{ fontSize: 14 }}>Your processed voice in your earphones. Wear earphones, or it will feed back. It turns off when you go live.</span></span>
              <button type="button" role="switch" aria-checked={hearing} aria-label="Hear yourself" className="v-switch v-tap" disabled={!graph} onClick={toggleHearing} data-testid="kit-hear-yourself"><i /></button>
            </div>
          </div>
        )}

        {step === 'track' && (
          <div className="v-col" style={{ gap: 14 }} data-testid="kit-step-track">
            <div className="v-card-dark v-col v-kit-card">
              <strong>Your earphones</strong>
              <div className="v-row" style={{ gap: 8 }} role="radiogroup" aria-label="Your earphones">
                {[['wired', 'Wired'], ['bluetooth', 'Bluetooth']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={earphones === k} className="v-chip v-chip-dark" aria-pressed={earphones === k} style={{ flex: 1, justifyContent: 'center' }} onClick={() => chooseEarphones(k)} data-testid={`kit-earphones-${k}`}>{l}</button>)}
              </div>
              {outputChoosable ? select('kit-output', 'Where the sound plays', devices.outputs, outPick, (id) => choose({ outputId: id }), 'kit-output-select') : <span className="v-muted" style={{ fontSize: 14 }}>This browser sends sound to the output chosen in your computer&rsquo;s own sound settings. Chrome and Edge let you choose it here.</span>}
              <MarkLine mark={states.track.mark} line={trackName ? `${trackName}. ${states.track.line}` : states.track.line} testid="kit-track-state" />
              {states.track.needsSync ? <span style={{ fontSize: 15 }}>Bluetooth earphones play late. Run <strong>Calibrate sync</strong> on the sound desk below so your voice and the track reach viewers together.</span> : null}
            </div>
            <div className="v-card-dark v-col v-kit-card" data-testid="kit-sound-desk">
              <strong>Sound desk</strong>
              <span className="v-muted" style={{ fontSize: 14 }}>Your backing track and set list, the headphone delay check, your vocal sound and your cues. This is the desk you have during the show, and what you set here goes into the show with you.</span>
              {graph ? (
                <AudioDeckPanel nodes={graph.nodes} audioContext={graph.audioContext} showEnded={false} showPhase="soundcheck"
                  artistAccessToken={accessToken} artistEmail={session?.user?.email || null}
                  sessionTarget={show ? { showId: show.id, slot: 'a' } : null} canEditSetList onSyncDelayChange={(ms) => setDelayMs(ms)} />
              ) : <span role="status">{micProblem ? 'The sound desk opens once the microphone is allowed (step 3).' : 'Opening the sound desk'}</span>}
            </div>
          </div>
        )}

        {step === 'phone' && (
          <div className="v-card-dark v-col v-kit-card" style={{ gap: 0 }} data-testid="kit-step-phone">
            {[['connection', 'Connection'], ['charging', 'Power'], ['dnd', 'Do Not Disturb']].map(([k, title], i) => {
              const row = states.phone.rows.find((r) => r.key === k) || { mark: 'checking', line: '' };
              return (
                <div key={k} className="v-row v-kit-row" style={{ borderTop: i ? '1px solid var(--v-line)' : 0 }} data-testid={`check-${k}`} data-status={checks[k].status}>
                  <Mark mark={row.mark} />
                  <span className="v-col" style={{ flex: 1, gap: 2 }}><strong>{title}</strong><span className="v-muted" style={{ fontSize: 14 }}>{row.line}</span></span>
                  {k === 'connection' && row.mark === 'warn' ? <button type="button" className="v-btn v-btn-ghost-dark" onClick={measureConnection} data-testid="kit-connection-again">Check again</button> : null}
                  {k === 'dnd' && checks.dnd.status !== 'ready' ? <button type="button" className="v-btn v-btn-ghost-dark" onClick={() => setCheck('dnd', { status: 'ready', detail: 'On (confirmed by you)' })}>Turn on</button> : null}
                </div>
              );
            })}
            <span className="v-muted" style={{ fontSize: 14, paddingTop: 10 }}>A browser cannot see Do Not Disturb, so that one is your word. Keep this tab open and in front during the show.</span>
          </div>
        )}

        {step === 'ready' && (
          <div className="v-col" style={{ gap: 14 }} data-testid="kit-step-ready">
            <div className="v-card-dark v-col v-kit-card" style={{ gap: 0 }}>
              {summaryRows(states, { camerasReady }).map((r, i) => (
                <button key={r.step} type="button" className="v-row v-kit-row" style={{ borderTop: i ? '1px solid var(--v-line)' : 0, width: '100%', textAlign: 'left' }} onClick={() => setStep(r.step)} data-testid={`kit-summary-${r.step}`}>
                  <Mark mark={r.mark} /><span style={{ flex: 1 }}>{r.step === 'phone' ? r.label.replace(/^Phone/, 'This computer') : r.label}</span>
                </button>
              ))}
            </div>
            <div className="v-card-dark v-col v-kit-card">
              <strong style={{ fontSize: 18 }} data-testid="kit-verdict">{verdict.line}</strong>
              <span className="v-muted">{show ? (untilSlot > 0 ? `Stay here and you go live on your own at ${new Date(slated).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} (in ${Math.ceil(untilSlot / 60000)} min).` : goingLive ? 'Going live now' : 'Your slot has started.') : goLiveLine({ show: show === undefined ? undefined : null })}</span>
              <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="v-btn v-btn-teal" onClick={save} data-testid="kit-save">{saved ? 'Saved' : 'Looks good'}</button>
                {show ? <a className="v-btn v-btn-ghost-dark" href={`/artist/console/${show.id}`} onClick={openConsole} data-testid="kit-to-console">Open the console</a> : null}
                <button type="button" className="v-btn v-btn-ghost-dark" onClick={saveSetup} data-testid="kit-save-setup">Save this setup</button>
              </div>
            </div>
            {setups.length ? (
              <div className="v-card-dark v-col v-kit-card" data-testid="kit-setups">
                <strong>Saved setups on this browser</strong>
                {setups.map((s) => (
                  <div key={s.id} className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <span className="v-col" style={{ flex: 1, gap: 2, minWidth: 160 }}><span>{s.name}</span><span className="v-muted" style={{ fontSize: 13 }}>{describeWebSetup(s)}</span></span>
                    <button type="button" className="v-btn v-btn-ghost-dark" onClick={() => applySetup(s)} aria-label={`Use ${s.name}`}>Use</button>
                    <button type="button" className="v-btn v-btn-ghost-dark" onClick={() => dropSetup(s.id)} aria-label={`Delete ${s.name}`}>Delete</button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}

        <nav className="v-row v-kit-nav" aria-label="Kit check steps">
          <button type="button" className="v-btn v-btn-ghost-dark" disabled={isFirstStep(step)} onClick={() => setStep(previousStep(step))} data-testid="kit-previous">Previous</button>
          {isLastStep(step) ? null : <button type="button" className="v-btn v-btn-teal" onClick={() => setStep(nextStep(step))} data-testid="kit-next">Next</button>}
        </nav>
      </section>
    </div>
  );
}
