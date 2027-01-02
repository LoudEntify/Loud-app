// Kit check — the rehearsal, as a walk. Nothing streams.
//
// Korey, 1 Dec: "kit check should follow a sequence and each step has
// its own screen. Once the step is complete it shows a green okay mark,
// and a next or previous button to go to the next or previous step. All
// this should appear on the video canvas."
//
// Until now this was one long scrolling list: a rig band, an opening
// picker, a small preview, a row of chips and seven check rows. Every
// part of it was true and the whole was hard to use standing in a venue
// with a phone in one hand.
//
// It is now six steps over the artist's own picture:
//
//   1 Camera        this device's lens, flip, rotate, zoom   (picture sharp)
//   2 More cameras  the cameras that are sending, and Add    (picture sharp)
//   3 Microphone    the level, and Hear yourself
//   4 Track         the cued track, earphones, Sync headphones
//   5 Phone ready   connection, power, Do Not Disturb
//   6 Ready         the summary, Go live, Save this setup
//
// lib/kitSteps.js decides what each step has earned; src/kit/ draws it.
// THIS file owns the things there must be exactly one of: the rehearsal
// room and its camera, the microphone, the measurements and what gets
// saved. The steps are views of them, so going back a step restarts
// nothing.
//
// The web twin (components/artist/KitCheckScreen.jsx) still posts to the
// same route with the same seven items, so a check saved from either
// place reads the same afterwards.
//
// What the device can and cannot measure has not changed, and is still
// the honesty of this screen:
//
//   connection  real. Three timed round trips for latency, then a timed
//               upload, because streaming needs the UP link.
//   charging    real, from expo-battery, and it keeps listening.
//   camera      the picture staying up, in front, for two minutes.
//   mic         real: the level of the raw input (src/audioMeter.js).
//   earphones   the artist's answer, plus a real measurement when they
//               run Sync headphones.
//   Do Not      the artist's answer. The system does not tell an app.
//   Disturb
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, AppState, BackHandler, Linking, Platform } from 'react-native';
import { Text } from '../../src/ui/Text';
import { router, useLocalSearchParams, useIsFocused } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import * as Battery from 'expo-battery';
import * as Device from 'expo-device';
import { Screen, ErrorPanel, OfflineBar, Skeleton, space, radius, textOnDark } from '../../src/ui';
import { api } from '../../src/api';
import { API_BASE } from '../../src/config';
import { supabase, useSession } from '../../src/session';
import { describeRig, rigSummary } from '@loud/lib/rig.js';
import { isLivePairing } from '@loud/lib/pairingLiveness.js';
import { OPENING_CUTS } from '@loud/lib/direction.js';
import { newMicWatch } from '@loud/lib/audio/meter.js';
import { usableDelayMs } from '@loud/lib/audio/sync.js';
import { viewersSeeLine } from '@loud/lib/camera/facing.js';
import {
  KIT_STEPS, STEP_KEYS, stepAt, stepIndex, nextStep, previousStep, kitStepStates, summaryRows,
  goLiveVerdict, goLiveLine, nextZoom, sendingTiles,
} from '@loud/lib/kitSteps.js';
import { defaultSetupName } from '@loud/lib/kitSetup.js';
import { cuesFromSheet, cueCountLine } from '@loud/lib/cueTake.js';
import { useRehearsalRoom, REHEARSAL_FAILED } from '../../src/rehearsalRoom';
import { AudioMeterProvider } from '../../src/audioMeter';
import { useHeadphoneDelay, restoreHeadphoneDelay } from '../../src/headphoneDelay';
import { useBackingTrack } from '../../src/backingTrack';
import { fetchTrack } from '../../src/trackLoader';
import { applyVocalChain } from '../../src/vocalChain';
import { useCameraPrefs, saveCameraPrefs } from '../../src/cameraPrefs';
import { useKitSetups, saveKitSetup, renameKitSetup, deleteKitSetup } from '../../src/kitSetups';
import { available as capturerAvailable } from '../../modules/loud-camera';
import { KitCanvas, ownPictureKind } from '../../src/kit/KitCanvas';
import { KitHeader, KitFooter, StepArea, Pill } from '../../src/kit/KitChrome';
import { StepCamera, StepCameras, StepMic, StepTrack, StepPhone, StepReady } from '../../src/kit/Steps';
import { SyncHeadphones } from '../../src/kit/SyncHeadphones';
import { SavedSetups, SaveSetupSheet } from '../../src/kit/Setups';
import { AddCamera } from '../../src/kit/AddCamera';
import { useRoomCameras } from '../../src/kit/useRoomCameras';

/** Two minutes of frames, as the board's "Held frames for 2 minutes" says. */
const HOLD_MS = 120_000;
/** The upload a stream needs, and the round trip above which it stutters. */
const MIN_UP_MBPS = 2.5;
const MAX_LATENCY_MS = 1000;
const PROBE_BYTES = 400 * 1024;

/**
 * What the route stores (app/api/artist/shows/[id]/kit-check/route.js
 * accepts exactly mic_signal, camera_frames, connection, charging, dnd,
 * headphones, framing). The steps group them; the record stays one row
 * per item so a check saved here and one saved from the browser compare.
 */
const ROWS = [
  // Measured, not confirmed: docs/CLAUDE.md §5, "watch mic on the raw input".
  { key: 'mic_signal', item: 'mic_signal', title: 'Mic signal' },
  { key: 'camera_frames', item: 'camera_frames', title: 'This device’s camera' },
  { key: 'connection', item: 'connection', title: 'Connection' },
  { key: 'charging', item: 'charging', title: 'Charging' },
  { key: 'dnd', item: 'dnd', title: 'Do Not Disturb' },
];

const START = {
  mic_signal: { status: 'checking', detail: 'Listening for your voice' },
  camera_frames: { status: 'checking', detail: 'Holding frames, 0 of 2 minutes' },
  connection: { status: 'checking', detail: 'Measuring' },
  charging: { status: 'checking', detail: 'Checking the battery' },
  dnd: { status: 'fix', detail: 'A call could interrupt your show' },
};

const DEVICE_WORD = Device.deviceType === Device.DeviceType?.TABLET ? 'tablet' : 'phone';

export default function KitCheck() {
  const { show: showParam, step: stepParam } = useLocalSearchParams();
  const { session, profile, loading, accessToken } = useSession();
  const focused = useIsFocused();
  const isArtist = profile?.role === 'artist';
  const [perm, requestPerm] = useCameraPermissions();

  // ── Where the artist is ──────────────────────────────────────
  // 'setups' (pick a saved one), 'steps', 'add' (a code for another
  // device, from step 2), 'sync' (the delay check, from step 4) or
  // 'save' (the sheet, from step 6).
  // A screen can ask for one step by name (the countdown's Cameras
  // button does), which opens straight on it.
  const asked = STEP_KEYS.includes(stepParam) ? stepParam : null;
  const [view, setView] = useState(asked ? 'steps' : null);
  const [stepKey, setStepKey] = useState(asked || KIT_STEPS[0].key);
  const step = stepAt(stepIndex(stepKey));

  const { setups, ready: setupsReady } = useKitSetups();
  useEffect(() => {
    // Decided once, when the list has been read: straight into step 1
    // for an artist with nothing saved, the list for one who has.
    if (view === null && setupsReady) setView(setups.length ? 'setups' : 'steps');
  }, [view, setupsReady, setups.length]);

  // ── This device's camera ─────────────────────────────────────
  const { prefs, ready: prefsReady } = useCameraPrefs();
  // Kit check joins the artist's own rehearsal room so the paired
  // cameras can be SEEN, and so this device's picture on screen is the
  // one being sent (src/kit/KitCanvas.js). It waits for the saved
  // camera settings so it opens the right lens the first time.
  const rehearsal = useRehearsalRoom({
    accessToken,
    enabled: Boolean(accessToken) && isArtist && prefsReady,
    orientation: 'portrait',
    facing: prefs.facing,
    flip: prefs.flip,
    zoom: prefs.zoom,
    turned: prefs.turned,
    fps: prefs.fps,
  });
  const permitted = Boolean(perm?.granted);
  const picture = ownPictureKind({ rehearsal, permitted, capturer: capturerAvailable });
  const zoomShown = rehearsal.zoomNow ?? prefs.zoom;

  // Camera permission, asked for once: without it there is no picture,
  // and the screen says so rather than showing black. Refused, it is
  // offered again behind a button; refused for good, the button opens
  // the phone's own settings, which is the only place it can be changed.
  useEffect(() => { if (perm && !perm.granted && perm.canAskAgain) requestPerm(); }, [perm, requestPerm]);
  const allowCamera = useCallback(() => {
    if (perm?.canAskAgain) requestPerm(); else Linking.openSettings().catch(() => {});
  }, [perm, requestPerm]);

  // ── The other cameras ────────────────────────────────────────
  const roomCameras = useRoomCameras(rehearsal.room);
  const localIdentity = rehearsal.room?.localParticipant?.identity || null;
  // Rebuilt every render on purpose: a camera that reconnects keeps its
  // identity and gets a new publication, and a remembered tile would go
  // on drawing the old one.
  // Without camera permission this device is not a camera, whatever the room says.
  const tiles = sendingTiles({ cameras: permitted ? roomCameras : roomCameras.filter((c) => c.identity !== localIdentity), localIdentity: permitted ? localIdentity : null, ownLive: picture === 'live' || picture === 'preview', deviceWord: DEVICE_WORD });
  const [showingKey, setShowingKey] = useState('own');
  const showing = tiles.find((t) => t.key === showingKey) || tiles.find((t) => t.own) || null;
  // A paired camera is only on the canvas on the cameras step. Every
  // other step is about this device.
  const remote = step.key === 'cameras' && showing && !showing.own ? showing.camera : null;

  // The saved pairings, for the record of the rig and nothing else on
  // this screen: what is DRAWN is what is sending (the room).
  const [rig, setRig] = useState(null);
  useEffect(() => {
    let alive = true;
    if (!accessToken) return undefined;
    api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'list' } })
      .then((r) => { if (alive) setRig(r.ok ? { pairings: r.data?.pairings || [], failed: false } : { pairings: [], failed: true }); });
    return () => { alive = false; };
  }, [accessToken]);
  const rigDevices = describeRig({ pairings: rig?.pairings || [], ownLive: permitted, isLive: isLivePairing });

  // Which camera the show opens on, as the artist left it.
  const [openingCut, setOpeningCut] = useState('main');
  const [savingCut, setSavingCut] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!accessToken) return undefined;
    api('/api/artist/direction', { accessToken }).then((r) => {
      if (alive && r.ok && r.data?.settings?.openingCut) setOpeningCut(r.data.settings.openingCut);
    });
    return () => { alive = false; };
  }, [accessToken]);

  const chooseOpeningCut = useCallback(async (next) => {
    if (!OPENING_CUTS.includes(next)) return false;
    const before = openingCut;
    setOpeningCut(next); setSavingCut(true);
    const read = await api('/api/artist/direction', { accessToken });
    const settings = { ...(read.data?.settings || {}), openingCut: next };
    const r = await api('/api/artist/direction', { method: 'PUT', accessToken, body: { settings } });
    setSavingCut(false);
    // Put it back rather than leave a choice on screen that was not
    // saved: an artist who sets the opening shot and finds Main on air
    // has been lied to by this screen.
    if (!r.ok) setOpeningCut(before);
    return r.ok;
  }, [accessToken, openingCut]);

  // ── The show this check is for ───────────────────────────────
  const [show, setShow] = useState(undefined);        // undefined while reading, null when there is none
  const [place, setPlace] = useState(null);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!loading && !session) router.replace('/signup?trigger=perform'); }, [loading, session]);

  // The one a reminder named, or the next one booked. Read from the
  // table under row-level security, the way the profile reads an
  // artist's own shows; there is no route that lists them.
  useEffect(() => {
    if (!accessToken || !session?.user?.id) return;
    if (showParam) {
      api(`/api/artist/shows/${showParam}/console`, { accessToken }).then((r) => {
        if (r.ok) setShow(r.data.show);
        else { setShow(null); setFailed(true); }
      });
      return;
    }
    supabase().from('shows')
      .select('id, title, slated_at, duration_minutes, actual_started_at, cancelled_at')
      .eq('artist_id', session.user.id).is('actual_started_at', null).is('cancelled_at', null)
      .gte('slated_at', new Date(Date.now() - 60 * 60_000).toISOString())
      .order('slated_at').limit(1)
      .then(({ data, error }) => { setShow(data?.[0] || null); if (error) setFailed(true); }, () => { setShow(null); setFailed(true); });
  }, [accessToken, session, showParam]);

  // The saved place, to name a setup after.
  useEffect(() => {
    if (!accessToken) return;
    supabase().from('places').select('id, name').limit(1).then(({ data }) => setPlace(data?.[0] || null), () => setPlace(null));
  }, [accessToken]);

  // ── The checks ───────────────────────────────────────────────
  const [checks, setChecks] = useState(START);
  const setCheck = useCallback((key, value) => setChecks((c) => ({ ...c, [key]: value })), []);
  const held = useRef({ camera_frames: null });

  // The hold: the picture has to stay up, and in front, for two
  // minutes. Leaving the app resets the clock, because frames stop
  // arriving when the device is showing something else. Turning the
  // lens around does not: it is the same camera hardware either way.
  useEffect(() => {
    if (!permitted) {
      setCheck('camera_frames', { status: 'fix', detail: 'Allow camera access to check it' });
      return undefined;
    }
    held.current.camera_frames = held.current.camera_frames ?? Date.now();
    const away = AppState.addEventListener('change', (s) => { if (s !== 'active') held.current.camera_frames = Date.now(); });
    const tick = setInterval(() => {
      const since = Date.now() - (held.current.camera_frames || Date.now());
      const mins = Math.floor(since / 60_000);
      const next = since >= HOLD_MS
        ? { status: 'ready', detail: 'Held frames for 2 minutes' }
        : { status: 'checking', detail: `Holding frames, ${mins} of 2 minutes` };
      // Only when the words change: this ticks every second and nothing
      // on screen depends on the seconds.
      setChecks((c) => (c.camera_frames.status === next.status && c.camera_frames.detail === next.detail ? c : { ...c, camera_frames: next }));
    }, 1000);
    return () => { clearInterval(tick); away.remove(); };
  }, [permitted, setCheck]);

  // Charging, and it keeps listening: a cable pulled out while the
  // artist is still here turns the row back to a warning.
  useEffect(() => {
    let sub;
    const read = (state, level) => setCheck('charging', state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL
      ? { status: 'ready', detail: 'Plugged in' }
      : { status: 'fix', detail: `On battery${Number.isFinite(level) && level >= 0 ? `, ${Math.round(level * 100)}%` : ''}. Plug in if you can.` });
    Promise.all([Battery.getBatteryStateAsync(), Battery.getBatteryLevelAsync().catch(() => NaN)])
      .then(([state, level]) => read(state, level), () => setCheck('charging', { status: 'skipped', detail: 'Cannot read the battery. Plug in if you can.' }));
    try {
      sub = Battery.addBatteryStateListener(({ batteryState }) => {
        Battery.getBatteryLevelAsync().then((level) => read(batteryState, level), () => read(batteryState, NaN));
      });
    } catch { sub = null; }
    return () => sub?.remove?.();
  }, [setCheck]);

  // Latency, then upload. Down is not the problem a stream has.
  const measureConnection = useCallback(async () => {
    setCheck('connection', { status: 'checking', detail: 'Measuring' });
    let ms = Infinity;
    try {
      for (let i = 0; i < 3; i += 1) {
        const t = Date.now();
        // eslint-disable-next-line no-await-in-loop
        await fetch(`${API_BASE}/api/build-info`, { cache: 'no-store' });
        ms = Math.min(ms, Date.now() - t);
      }
    } catch {
      setOffline(true);
      setCheck('connection', { status: 'fix', detail: 'No connection' });
      return;
    }
    setOffline(false);
    let upMbps = null;
    if (accessToken) {
      try {
        const t = Date.now();
        const r = await fetch(`${API_BASE}/api/artist/net-probe`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${accessToken}` },
          body: 'x'.repeat(PROBE_BYTES),
        });
        const took = Math.max(1, Date.now() - t);
        const { bytes } = r.ok ? await r.json() : {};
        if (bytes) upMbps = Math.round(((bytes * 8) / took / 1000) * 10) / 10;
      } catch { upMbps = null; }
    }
    const ok = ms < MAX_LATENCY_MS && (upMbps == null || upMbps >= MIN_UP_MBPS);
    const numbers = `${ms} ms${upMbps == null ? '' : `, ${upMbps} Mb/s up`}`;
    setCheck('connection', ok
      ? { status: 'ready', detail: `Strong enough to stream (${numbers})` }
      : { status: 'fix', detail: `Slow right now (${numbers}). Move closer to the router or use mobile data.` });
  }, [accessToken, setCheck]);

  useEffect(() => { if (accessToken) measureConnection(); }, [accessToken, measureConnection]);

  // Do Not Disturb. An app is not told whether it is on, so this opens
  // the system's own switch where it can, and then takes the artist's
  // word for it. The record says it was their word.
  const [dndOpened, setDndOpened] = useState(false);
  const dnd = useMemo(() => ({
    opened: dndOpened,
    open: async () => {
      setDndOpened(true);
      try {
        if (Platform.OS === 'android') await Linking.sendIntent('android.settings.ZEN_MODE_SETTINGS');
      } catch { /* no such screen on this phone: the artist turns it on from the status bar */ }
    },
    confirm: () => setCheck('dnd', { status: 'ready', detail: 'On (confirmed by you)' }),
  }), [dndOpened, setCheck]);

  // ── Microphone ───────────────────────────────────────────────
  // One meter for the mic and track steps, held by a provider so its
  // ten readings a second redraw the bar and nothing else. It stays open
  // across both steps on purpose: "Hear yourself" switched on at step 3
  // keeps playing at step 4, where the track is, so voice and track can
  // be heard together. In front only: a screen left underneath another
  // must not go on holding the microphone.
  const micOpen = isArtist && focused && view !== 'setups' && (step.key === 'mic' || step.key === 'track');
  const micWatch = useRef(newMicWatch());
  const onMicVerdict = useCallback((v) => setCheck('mic_signal', v), [setCheck]);

  // The artist's saved sound, put on the phone the first time they ask
  // to hear themselves here. Kit check has no sound controls, so without
  // this the monitor would play the dry microphone and the artist would
  // be checking a sound that is not the one going out. Once per visit.
  const chainSent = useRef(false);
  const ensureChain = useCallback(async () => {
    if (chainSent.current) return;
    const r = await api('/api/artist/audio', { accessToken }).catch(() => null);
    // A read that failed sends nothing, so a chain already set (from
    // Settings, a minute ago) is not replaced by the preset.
    if (!r?.ok) return;
    await applyVocalChain(r.data?.settings);
    chainSent.current = true;
  }, [accessToken]);

  // ── Track and earphones ──────────────────────────────────────
  const backing = useBackingTrack();
  const hasTrack = backing.transport.state !== 'empty';
  const [earphonesSaid, setEarphonesSaid] = useState(null);
  const earphones = backing.headphones || earphonesSaid;
  const setHeadphones = backing.setHeadphones;
  const onEarphones = useCallback((kind) => { setEarphonesSaid(kind); setHeadphones(kind); }, [setHeadphones]);
  // What is saved for this track's cuts, for the line under "Cue the
  // cuts". Read again each time kit check comes back to the front, so
  // it is right after the artist has been to the cue screen and saved.
  const trackHash = backing.rowHash || null;
  const [cutsLine, setCutsLine] = useState(null);
  useEffect(() => {
    if (!accessToken || !trackHash || !focused) return undefined;
    let stop = false;
    api(`/api/cue-sheets?track_hash=${trackHash}`, { accessToken }).then((r) => {
      if (stop || !r.ok) return;
      const n = cuesFromSheet(r.data?.sheet).cues;
      setCutsLine(n.length ? `${cueCountLine(n)} saved` : null);
    }, () => {});
    return () => { stop = true; };
  }, [accessToken, trackHash, focused]);
  // The track stops when the artist leaves its step, by any road: Next,
  // Previous, the sync screen, another screen opened on top, or closing
  // kit check. Korey, 1 Dec: "when I leave the backing track page from
  // kit check the playing audio should stop playing." It is left cued,
  // so coming back and pressing Play carries on.
  const onTrackStep = view === 'steps' && step.key === 'track' && focused;
  const playing = useRef({ state: 'empty', toggle: null });
  playing.current = { state: backing.transport.state, toggle: backing.togglePlay };
  const wasOnTrackStep = useRef(false);
  useEffect(() => {
    if (wasOnTrackStep.current && !onTrackStep && playing.current.state === 'playing') playing.current.toggle();
    wasOnTrackStep.current = onTrackStep;
  }, [onTrackStep]);
  useEffect(() => () => { if (playing.current.state === 'playing') playing.current.toggle?.(); }, []);

  const measuredDelay = useHeadphoneDelay();
  const delayMs = measuredDelay ? Math.round(usableDelayMs(measuredDelay)) : null;

  // ── What each step has earned ────────────────────────────────
  const camerasReady = tiles.length;
  const states = useMemo(() => kitStepStates({
    picture: picture === 'preview' ? 'live' : picture,
    pictureError: rehearsal.error,
    camerasReady,
    checks,
    hasTrack,
    headphones: earphones,
    delayMs,
  }), [picture, rehearsal.error, camerasReady, checks, hasTrack, earphones, delayMs]);
  const verdict = goLiveVerdict(states);

  // ── Saving the check, and going on ───────────────────────────
  const save = useCallback(async () => {
    if (!accessToken) return false;
    setSaving(true); setFailed(false);
    const items = ROWS.map((r) => ({ item: r.item, status: checks[r.key].status, detail: `${r.title}: ${checks[r.key].detail}` }));
    items.push({
      item: 'headphones',
      status: !hasTrack ? 'skipped' : states.track.mark === 'ok' ? 'ready' : 'fix',
      detail: `Headphones: ${states.track.line}`,
    });
    const framing = picture === 'live' || picture === 'preview' ? 'ready' : 'fix';
    items.push({ item: 'framing', status: framing, detail: framing === 'ready' ? `Framing set. ${rigSummary(rigDevices)}` : 'No picture to frame' });
    const r = await api(`/api/artist/shows/${show?.id || 'none'}/kit-check`, { method: 'POST', accessToken, body: { items } });
    setSaving(false);
    if (!r.ok) { setFailed(true); return false; }
    return true;
  }, [accessToken, checks, hasTrack, states.track, picture, rigDevices, show]);

  const finish = useCallback(async () => {
    const ok = await save();
    if (!ok) return;
    if (show?.id) router.push(`/artist/countdown/${show.id}`);
    else router.back();
  }, [save, show]);

  // ── Saved setups ─────────────────────────────────────────────
  const [setupBusy, setSetupBusy] = useState(null);
  const [setupNote, setSetupNote] = useState(null);
  const [setupError, setSetupError] = useState(null);

  /** What a setup saved right now would hold. */
  const draft = useCallback(async () => {
    // The sound settings as they are on the account at this moment.
    const sound = await api('/api/artist/audio', { accessToken }).catch(() => null);
    return {
      camera: { ...prefs, zoom: zoomShown },
      cameras: { count: Math.max(1, camerasReady), openingCut },
      sound: sound?.ok ? sound.data?.settings || null : null,
      track: hasTrack && backing.transport.trackId
        ? { id: backing.transport.trackId, title: backing.title || 'Your cued track', sha256: backing.rowHash }
        : null,
      headphones: earphones,
      delay: measuredDelay,
    };
  }, [accessToken, prefs, zoomShown, camerasReady, openingCut, hasTrack, backing.transport.trackId, backing.title, backing.rowHash, earphones, measuredDelay]);

  const [pending, setPending] = useState(null);       // the draft the sheet is showing
  const openSave = useCallback(async () => {
    setSetupError(null);
    setPending(await draft());
    setView('save');
  }, [draft]);

  const confirmSave = useCallback(async (name) => {
    if (!pending) return;
    setSetupBusy('save');
    const r = await saveKitSetup({ name, ...pending });
    setSetupBusy(null);
    if (!r.ok) { setSetupError(r.error); return; }
    setSetupNote(r.kept
      ? `Saved as “${r.setup.name}”. It will be here the next time you open kit check.`
      : `Saved as “${r.setup.name}” for now, but this device would not store it. It may not be here next time.`);
    setPending(null);
    setView('steps');
  }, [pending]);

  /**
   * Use a saved setup: put every part of it back, then start at step 1.
   * Each part is put back on its own, so one that cannot be (a track
   * deleted since) is said in a sentence and does not stop the rest.
   */
  const applySetup = useCallback(async (setup) => {
    setSetupBusy(setup.id); setSetupError(null);
    const missed = [];

    await saveCameraPrefs(setup.camera);

    if (setup.cameras.openingCut && setup.cameras.openingCut !== openingCut) {
      const ok = await chooseOpeningCut(setup.cameras.openingCut);
      if (!ok) missed.push('which camera opens the show');
    }

    if (setup.sound) {
      const r = await api('/api/artist/audio', { method: 'PUT', accessToken, body: { settings: setup.sound } }).catch(() => null);
      if (r?.ok) { await applyVocalChain(r.data?.settings || setup.sound).catch(() => {}); chainSent.current = true; } else missed.push('your sound settings');
    }

    if (setup.delay) await restoreHeadphoneDelay(setup.delay);
    if (setup.headphones) setEarphonesSaid(setup.headphones);

    if (setup.track) {
      let loaded = { ok: false };
      // A track needs an answer about earphones before it may play
      // (lib/audio/tracks.js). A setup saved without one cannot cue it.
      if (setup.track.sha256 && setup.headphones) {
        try {
          const got = await fetchTrack({ id: setup.track.id, rowHash: setup.track.sha256, accessToken });
          if (got.ok) {
            loaded = await backing.load({ path: got.path, trackId: setup.track.id, rowHash: setup.track.sha256, fileHash: setup.track.sha256, headphones: setup.headphones, title: setup.track.title });
          }
        } catch { loaded = { ok: false }; }
      }
      if (!loaded.ok) missed.push(`the track “${setup.track.title}”`);
    }

    setSetupBusy(null);
    setSetupNote(missed.length
      ? `Loaded “${setup.name}”, except ${missed.join(' and ')}. Set that again as you go through.`
      : `Loaded “${setup.name}”. Go through each step to check it is right tonight.`);
    setStepKey(KIT_STEPS[0].key);
    setView('steps');
  }, [accessToken, openingCut, chooseOpeningCut, backing]);

  // ── Moving about ─────────────────────────────────────────────
  const goTo = useCallback((key) => { setStepKey(key); setShowingKey('own'); }, []);
  const backToSteps = useCallback(() => setView('steps'), []);
  // The jobs the added cameras hold, for giving the next one a free job.
  const rolesSending = tiles.filter((t) => !t.own).map((t) => t.cut);
  const close = useCallback(() => router.back(), []);

  // The phone's own back button goes back one thing, the way Previous
  // does: out of the sync screen or the save sheet, then back a step,
  // and only from the first step out of kit check.
  useEffect(() => {
    if (!focused) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (view === 'sync' || view === 'save' || view === 'add') { setView('steps'); return true; }
      if (view === 'steps' && stepIndex(stepKey) > 0) { goTo(previousStep(stepKey)); return true; }
      return false;
    });
    return () => sub.remove();
  }, [focused, view, stepKey, goTo]);

  // ── Camera step presses ──────────────────────────────────────
  const limits = rehearsal.limits;
  const onFacing = useCallback((facing) => { if (facing !== prefs.facing) saveCameraPrefs({ facing, zoom: 1 }); }, [prefs.facing]);
  const onFlip = useCallback(() => saveCameraPrefs({ flip: !prefs.flip }), [prefs.flip]);
  const onFps = useCallback((fps) => { if (fps !== prefs.fps) saveCameraPrefs({ fps }); }, [prefs.fps]);
  const onTurn = useCallback(() => saveCameraPrefs({ turned: !prefs.turned }), [prefs.turned]);
  const onZoom = useCallback((direction) => {
    if (!limits) return;
    saveCameraPrefs({ zoom: nextZoom(zoomShown, direction, limits) });
  }, [limits, zoomShown]);

  if (loading || view === null) return <KitSkeleton />;

  if (profile && !isArtist) {
    return (
      <Screen dark>
        <View style={{ padding: space.screenEdge, paddingTop: 56, gap: space.l }}>
          <Text style={[textOnDark.screenTitle, { fontSize: 28 }]}>Kit check</Text>
          <ErrorPanel
            title="Kit check is for artists"
            body="Add performing to this account and your mic and cameras get checked here."
            onRetry={undefined}
            backLabel="Your profile"
            onBack={() => router.replace('/profile')}
            testID="kit-not-artist"
          />
        </View>
      </Screen>
    );
  }

  const cutOfShowing = showing?.cut || null;
  const opening = tiles.length > 1 && cutOfShowing && OPENING_CUTS.includes(cutOfShowing)
    ? { isOpening: cutOfShowing === openingCut, saving: savingCut, choose: () => chooseOpeningCut(cutOfShowing) }
    : null;

  let body = null;
  if (view === 'setups') {
    body = (
      <>
        <KitHeader stepKey={step.key} title="Kit check" sub={goLiveLine({ show })} onClose={close} bar={false} />
        <SavedSetups
          setups={setups}
          busyId={setupBusy}
          error={setupError}
          onUse={applySetup}
          onRename={renameKitSetup}
          onDelete={deleteKitSetup}
          onFresh={() => setView('steps')}
        />
      </>
    );
  } else if (view === 'sync') {
    body = (
      <>
        <KitHeader stepKey="track" title="Sync headphones" sub="Part of step 4" onClose={() => setView('steps')} closeLabel="Back to track and headphones" bar={false} />
        <StepArea>
          <View style={{ flex: 1 }} />
          <SyncHeadphones onDone={() => setView('steps')} />
          <View style={{ height: 24 }} />
        </StepArea>
      </>
    );
  } else if (view === 'add') {
    body = (
      <>
        <KitHeader stepKey="cameras" title="More cameras" sub="Part of step 2" onClose={backToSteps} closeLabel="Back to your cameras" bar={false} />
        <StepArea>
          <View style={{ flex: 1 }} />
          <AddCamera accessToken={accessToken} rolesSending={rolesSending} onDone={backToSteps} />
          <View style={{ height: 24 }} />
        </StepArea>
      </>
    );
  } else if (view === 'save') {
    body = (
      <SaveSetupSheet
        draft={pending}
        defaultName={defaultSetupName({ place: place?.name, cameraCount: camerasReady })}
        saving={setupBusy === 'save'}
        error={setupError}
        onSave={confirmSave}
        onCancel={() => { setPending(null); setView('steps'); }}
      />
    );
  } else {
    body = (
      <>
        <KitHeader stepKey={step.key} title={step.title} onClose={close} />
        {offline ? <View style={{ paddingHorizontal: 12, paddingTop: 8 }}><OfflineBar testID="kit-offline" /></View> : null}

        <StepArea>
        {step.key === 'camera' ? (
          <StepCamera
            state={states.camera}
            prefs={prefs}
            zoom={zoomShown}
            limits={limits}
            controls={picture === 'live' && rehearsal.limits ? 'full' : 'lens'}
            viewersSee={viewersSeeLine(prefs.facing, prefs.flip)}
            onFacing={onFacing}
            onFlip={onFlip}
            onTurn={onTurn}
            onZoom={onZoom}
            rates={rehearsal.rates}
            onFps={onFps}
            problem={rehearsal.phase === REHEARSAL_FAILED ? rehearsal.error : null}
            onRetry={permitted && rehearsal.phase === REHEARSAL_FAILED ? rehearsal.start : null}
            onAllow={permitted ? null : allowCamera}
          />
        ) : null}

        {step.key === 'cameras' ? (
          <StepCameras
            state={states.cameras}
            tiles={tiles.map((t) => (t.own ? { ...t, mirror: prefs.facing === 'front' } : t))}
            ownTrack={rehearsal.preview}
            showingKey={showing?.key || 'own'}
            onShow={setShowingKey}
            onAdd={() => setView('add')}
            opening={opening}
          />
        ) : null}

        {step.key === 'mic' ? (
          <StepMic
            state={states.mic}
            watch={micWatch}
            onVerdict={onMicVerdict}
            ensureChain={ensureChain}
            onSoundSettings={() => router.push('/settings/audio')}
          />
        ) : null}

        {step.key === 'track' ? (
          <StepTrack
            state={states.track}
            earphones={earphones}
            onEarphones={onEarphones}
            onSync={() => setView('sync')}
            onChooseTrack={() => router.push('/settings/studio')}
            onCueCuts={() => router.push('/artist/cues')}
            cutsLine={cutsLine}
          />
        ) : null}

        {step.key === 'phone' ? <StepPhone state={states.phone} onMeasureAgain={measureConnection} dnd={dnd} /> : null}

        {step.key === 'ready' ? (
          <StepReady
            rows={summaryRows(states, { camerasReady })}
            verdict={verdict}
            line={goLiveLine({ show })}
            goLabel={show ? 'Go live' : 'Finish kit check'}
            onGo={finish}
            onJump={goTo}
            busy={saving}
            note={failed ? 'We could not save this check. Your settings are still right. Try again.' : null}
          />
        ) : null}

        {setupNote && (step.key === 'camera' || step.key === 'ready') ? (
          <Text style={[textOnDark.supporting, { marginHorizontal: 24, marginTop: 10, color: '#dbe5ec' }]} accessibilityLiveRegion="polite" testID="kit-setup-note">{setupNote}</Text>
        ) : null}
        </StepArea>

        <KitFooter
          stepKey={step.key}
          onPrevious={() => goTo(previousStep(step.key))}
          onNext={() => goTo(nextStep(step.key))}
          right={step.key === 'ready'
            ? <Pill onPress={openSave} height={52} style={{ flex: 1 }} testID="kit-save-setup">Save this setup</Pill>
            : null}
        />
      </>
    );
  }

  return (
    <Screen dark>
      <KitCanvas rehearsal={rehearsal} permitted={permitted} remote={remote} facing={prefs.facing} sharp={view === 'steps' && step.sharp} />
      <AudioMeterProvider enabled={micOpen}>
        <View style={{ flex: 1 }} testID={`kit-view-${view}-${step.key}`}>{body}</View>
      </AudioMeterProvider>
    </Screen>
  );
}

function KitSkeleton() {
  return (
    <Screen dark>
      <View style={{ flex: 1, padding: space.screenEdge, paddingTop: 52, gap: space.m }}>
        <Skeleton width={160} height={28} />
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} width={48} height={4} radius={2} />)}
        </View>
        <View style={{ flex: 1 }} />
        <Skeleton width="100%" height={220} radius={radius.cardLg} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Skeleton width="48%" height={52} radius={26} />
          <Skeleton width="48%" height={52} radius={26} />
        </View>
      </View>
    </Screen>
  );
}
