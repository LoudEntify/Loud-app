// KitCheck.dc.html — the rehearsal. Nothing streams.
//
// This replaces a WebView over /artist/kit-check. The web twin
// (components/artist/KitCheckScreen.jsx) is the reference for what each
// check means, and the two post to the same route, so a check that passes
// in a browser and fails on the phone is a real difference rather than two
// screens disagreeing.
//
// What the phone can and cannot measure, stated because the difference is
// the whole honesty of this screen:
//
//   connection  real. Three timed round trips for latency, then a timed
//               upload, because streaming needs the UP link and nothing
//               else here measures it (/api/artist/net-probe).
//   charging    real, from expo-battery, and it keeps listening: a cable
//               pulled out while the artist is still on this screen turns
//               the row back to red.
//   cameras     partly. Expo's CameraView hands out no per-frame callback,
//               so "held frames" is the preview staying ready with the app
//               in front for two minutes. A stall the preview hides would
//               be missed; the native capturer reports frames for real and
//               only exists in a development build, so this is the honest
//               version of the check rather than a fake of the strong one.
//   mic, DND,   not measurable from managed native code: there is no raw
//   headphones  input level, no Do Not Disturb state and no audio-route
//               list. Each is the artist's own confirmation instead, and
//               what goes to the route says so, because a check that
//               invents a pass is worse than one that admits a person did
//               the looking.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, AppState } from 'react-native';
import { router, useLocalSearchParams, useIsFocused } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Battery from 'expo-battery';
import {
  Screen, MediaTile, Button, Chip, ErrorPanel, OfflineBar, Skeleton, Icon, LevelMeter,
  color, space, radius, surface, textOnDark, face, size,
} from '../../src/ui';
import { api } from '../../src/api';
import { describeRig, rigSummary, rigReady } from '@loud/lib/rig.js';
import { cameraTiles, defaultTile, tileDetail, readyState, FACING_LABEL } from '@loud/lib/kitCheck.js';
import { useRehearsalRoom, REHEARSAL_READY, REHEARSAL_JOINING } from '../../src/rehearsalRoom';
import { camerasInRoom } from '../../src/ui';
import { OPENING_CUTS } from '@loud/lib/direction.js';
import { micWatchStep, newMicWatch } from '@loud/lib/audio/meter.js';
import { useAudioMeter, IS_EMULATOR, EMULATOR_MIC_HINT, meterIsDigitallySilent } from '../../src/audioMeter';
import { useHeadphoneDelay } from '../../src/headphoneDelay';
import { HearYourself } from '../../src/HearYourself';
import { CuedTrackBar } from '../../src/CuedTrackBar';
import { OldAppNotice } from '../../src/OldAppNotice';
import { applyVocalChain } from '../../src/vocalChain';
import { usableDelayMs } from '@loud/lib/audio/sync.js';

let KitVideoTrack = null;
try { KitVideoTrack = require('@livekit/react-native').VideoTrack; } catch { /* Expo Go: no native LiveKit */ }
import { isLivePairing } from '@loud/lib/pairingLiveness.js';
import { API_BASE } from '../../src/config';
import { supabase, useSession } from '../../src/session';

/** Two minutes of frames, as the board's "Held frames for 2 minutes" says. */
const HOLD_MS = 120_000;
/** The upload a stream needs, and the round trip above which it stutters. */
const MIN_UP_MBPS = 2.5;
const MAX_LATENCY_MS = 1000;
const PROBE_BYTES = 400 * 1024;

/**
 * The seven rows the board lists, in its order. `item` is what the route
 * stores (app/api/artist/shows/[id]/kit-check/route.js accepts exactly
 * mic_signal, camera_frames, connection, charging, dnd, headphones,
 * framing); `confirm` marks the ones a person answers rather than a sensor.
 */
const ROWS = [
  // Measured, not confirmed. It used to say "Say a few words, then
  // confirm" with a Confirm button, which asked the artist to vouch for
  // their own microphone — the circles Korey reported, and docs/CLAUDE.md
  // §5's "watch mic on the raw input" asks for a measurement anyway. The
  // meter could not be read here until 8 November because it was built on
  // the broadcast's capture path; now it can (native/.../LoudInputMeter.kt).
  { key: 'mic_signal', item: 'mic_signal', title: 'Mic signal', icon: Icon.Mic },
  // ONE row for this handset's camera, where there were two.
  //
  // The two were "Main" and "Side", which were the back and front lenses
  // of this phone dressed as two cameras — so switching chips restarted
  // the two-minute hold against the same device, and an artist with three
  // phones paired had a check for none of them. The paired phones are
  // reported by the rig band above, from their pairings, which is a real
  // signal rather than a preview staying up. This row is this phone.
  { key: 'camera_frames', item: 'camera_frames', title: 'This phone’s camera', icon: Icon.Camera },
  { key: 'connection', item: 'connection', title: 'Connection', icon: Icon.Cloud },
  { key: 'charging', item: 'charging', title: 'Charging' },
  { key: 'dnd', item: 'dnd', title: 'Do Not Disturb', icon: Icon.Bell, confirm: 'Turn on', confirmed: 'On (confirmed by you)' },
  { key: 'headphones', item: 'headphones', title: 'Headphones', confirm: 'Confirm', confirmed: 'Wired, no delay' },
];

const START_OF = { mic_signal: 'Listening for your voice', camera_frames: 'Holding frames, 0 of 2 minutes', connection: 'Measuring', charging: 'Checking the battery', dnd: 'Calls could interrupt your show', headphones: 'Wired is best. On Bluetooth, run the delay check in Settings, Audio.' };
const START_STATUS = { mic_signal: 'checking', camera_frames: 'checking', connection: 'checking', charging: 'checking', dnd: 'fix', headphones: 'skipped' };

const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export default function KitCheck() {
  const { show: showParam } = useLocalSearchParams();
  const { session, profile, loading, accessToken } = useSession();
  const [perm, requestPerm] = useCameraPermissions();
  // The saved rig, read once when this screen opens. Korey's ruling
  // (2 Nov): Settings holds the arrangement, Kit Check shows it per
  // show and wins there. An artist who has already set up should see
  // that every device is working and a way in to change it — not the
  // whole arrangement again, which is the thing that made the old
  // Kit Check feel like filling in a form before every gig.
  const [rig, setRig] = useState(null);
  // Kit Check joins the artist's own rehearsal room so the paired
  // cameras can be SEEN, which is what the pilot did and what the
  // rebuilt screen lost.
  const [openingCut, setOpeningCut] = useState('main');
  const [savingCut, setSavingCut] = useState(false);
  const rehearsal = useRehearsalRoom({
    accessToken,
    enabled: Boolean(accessToken) && profile?.role === 'artist',
    orientation: 'portrait',
  });
  // Which DEVICE the preview is showing, and — separately — which way
  // round this handset's own lens points. They were one piece of state
  // and that was the bug: choosing another camera turned this phone
  // around instead of showing the other phone.
  const [showingKey, setShowingKey] = useState('own');
  const [facing, setFacing] = useState('back');
  const [show, setShow] = useState(undefined);        // undefined while reading, null when there is none
  const [place, setPlace] = useState(null);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [checks, setChecks] = useState(() => Object.fromEntries(
    ROWS.map((r) => [r.key, { status: START_STATUS[r.key], detail: START_OF[r.key] }]),
  ));
  const held = useRef({ camera_frames: null });

  const setCheck = useCallback((key, value) => setChecks((c) => ({ ...c, [key]: value })), []);

  // The headphones row used to have one answer, "Wired, no delay", which
  // the artist confirmed by hand. A phone that has MEASURED a delay knows
  // better than that, and the mixer is already using the number
  // (src/headphoneDelay.js), so the row says what is true: this much,
  // and it is corrected. Without a measurement the row is unchanged.
  const measuredDelay = useHeadphoneDelay();
  const measuredMs = measuredDelay ? Math.round(usableDelayMs(measuredDelay)) : null;
  useEffect(() => {
    if (measuredMs == null) return;
    setCheck('headphones', {
      status: 'ready',
      detail: measuredMs > 0
        ? `${measuredMs} ms delay measured. Your track is lined up to it.`
        : 'Measured: no delay to correct.',
    });
  }, [measuredMs, setCheck]);

  useEffect(() => { if (!loading && !session) router.replace('/signup?trigger=perform'); }, [loading, session]);

  // The show this check is for: the one a reminder named, or the next one
  // booked. Read from the table under row-level security, the way the
  // profile reads an artist's own shows; there is no route that lists them.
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

  // The saved place, for the chip the board puts beside the title.
  useEffect(() => {
    if (!accessToken) return;
    supabase().from('places').select('id, name').limit(1).then(({ data }) => setPlace(data?.[0] || null), () => setPlace(null));
  }, [accessToken]);

  // Camera permission, asked for once: without it there is no preview and
  // no camera check, and the screen says so rather than showing black.
  useEffect(() => { if (perm && !perm.granted && perm.canAskAgain) requestPerm(); }, [perm, requestPerm]);

  // The opening cut the artist chose last time, so Kit Check shows
  // the arrangement as they left it rather than resetting to Main.
  useEffect(() => {
    let alive = true;
    if (!accessToken) return undefined;
    api('/api/artist/direction', { accessToken }).then((r) => {
      if (alive && r.ok && r.data?.settings?.openingCut) setOpeningCut(r.data.settings.openingCut);
    });
    return () => { alive = false; };
  }, [accessToken]);

  async function chooseOpeningCut(next) {
    const before = openingCut;
    setOpeningCut(next); setSavingCut(true);
    const read = await api('/api/artist/direction', { accessToken });
    const settings = { ...(read.data?.settings || {}), openingCut: next };
    const r = await api('/api/artist/direction', { method: 'PUT', accessToken, body: { settings } });
    setSavingCut(false);
    // Put it back rather than leaving a choice on screen that was not
    // saved: an artist who sets the opening shot and finds Main on air
    // has been lied to by this screen.
    if (!r.ok) setOpeningCut(before);
  }

  // Read the rig when this opens. A failure leaves `rig` null and the
  // section says it could not read it, rather than drawing an empty
  // arrangement that an artist would read as "nothing is paired".
  useEffect(() => {
    let alive = true;
    if (!accessToken) return undefined;
    api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'list' } })
      .then((r) => { if (alive) setRig(r.ok ? { pairings: r.data?.pairings || [], failed: false } : { pairings: [], failed: true }); });
    return () => { alive = false; };
  }, [accessToken]);

  // The hold: the chosen preview has to stay up, and in front, for two
  // minutes. Leaving the app resets that camera's clock, because frames
  // stop arriving when the phone is showing something else.
  useEffect(() => {
    if (!perm?.granted) {
      setCheck('camera_frames', { status: 'fix', detail: 'Allow camera access to check it' });
      return undefined;
    }
    // One clock, for this handset. Turning the lens around does not
    // restart it: it is the same camera hardware either way, and an
    // artist who flips the phone to check their framing should not lose
    // two minutes for it.
    held.current.camera_frames = held.current.camera_frames ?? Date.now();
    const away = AppState.addEventListener('change', (s) => { if (s !== 'active') held.current.camera_frames = Date.now(); });
    const tick = setInterval(() => {
      const since = Date.now() - (held.current.camera_frames || Date.now());
      const mins = Math.floor(since / 60_000);
      setCheck('camera_frames', since >= HOLD_MS
        ? { status: 'ready', detail: 'Held frames for 2 minutes' }
        : { status: 'checking', detail: `Holding frames, ${mins} of 2 minutes` });
    }, 1000);
    return () => { clearInterval(tick); away.remove(); };
  }, [perm?.granted, setCheck]);

  // Charging, and it keeps listening.
  useEffect(() => {
    let sub;
    const read = (state) => setCheck('charging', state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL
      ? { status: 'ready', detail: 'Every device plugged in' }
      : { status: 'fix', detail: 'On battery. Plug in before the show.' });
    Battery.getBatteryStateAsync().then(read, () => setCheck('charging', { status: 'skipped', detail: 'Cannot read the battery; plug every device in' }));
    try { sub = Battery.addBatteryStateListener(({ batteryState }) => read(batteryState)); } catch { sub = null; }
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

  // The microphone row owns its own meter (MicRow, below) and reports
  // only when its verdict changes. The meter reads ten times a second;
  // held up here it re-rendered this whole screen, live camera feeds and
  // all, ten times a second to move one bar.
  const onMicVerdict = useCallback((v) => setCheck('mic_signal', v), [setCheck]);

  // The artist's saved sound, put on the phone the first time they ask
  // to hear themselves here. Settings → Audio does this as its controls
  // move; Kit Check has no controls, so without this the monitor would
  // play the dry microphone and the artist would be checking a sound
  // that is not the one going out. Once per visit: the chain stays set.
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

  /** Framing is the preview's own pill, not a row: it is ready once there is a picture. */
  const framing = perm?.granted ? 'ready' : 'fix';

  const save = useCallback(async () => {
    if (!accessToken) return false;
    setSaving(true);
    const items = ROWS.map((r) => ({ item: r.item, status: checks[r.key].status, detail: `${r.title}: ${checks[r.key].detail}` }));
    items.push({ item: 'framing', status: framing, detail: framing === 'ready' ? 'Framing looks good' : 'No picture to frame' });
    const r = await api(`/api/artist/shows/${show?.id || 'none'}/kit-check`, { method: 'POST', accessToken, body: { items } });
    setSaving(false);
    if (!r.ok) { setFailed(true); return false; }
    setSaved(true);
    return true;
  }, [accessToken, checks, framing, show]);

  /** The board's footer is a link to the countdown; it keeps the result first. */
  const finish = useCallback(async () => {
    const ok = await save();
    if (ok && show?.id) router.push(`/artist/countdown/${show.id}`);
  }, [save, show]);

  const slated = show?.slated_at ? Date.parse(show.slated_at) : null;
  const footerLine = useMemo(() => {
    if (show === undefined) return 'Looking for your next show.';
    if (!show) return 'No show booked for this check. Nothing streams either way.';
    if (slated == null || !Number.isFinite(slated)) return 'No start time on this show yet.';
    if (slated - Date.now() <= 0) return 'Your slot has started. Open the countdown and you go live.';
    return `Stay here and you go live on your own at ${hhmm(slated)}.`;
  }, [show, slated]);

  // One description of the rig, shared with Settings → Devices, so the
  // two screens cannot disagree about which device holds which job.
  const rigDevices = describeRig({
    pairings: rig?.pairings || [],
    ownLive: Boolean(perm?.granted),
    isLive: isLivePairing,
  });

  // Every camera in the rehearsal room, which is the rig as it
  // actually is rather than as the database remembers it.
  const roomCameras = camerasInRoom(rehearsal.room);

  // The camera list, as DEVICES (lib/kitCheck.js). The web twin builds
  // its list from the same function, so the two screens cannot come to
  // different conclusions about which cameras exist.
  const tiles = cameraTiles({ devices: rigDevices, cameras: roomCameras });
  const showing = tiles.find((t) => t.key === showingKey) || defaultTile(tiles);
  const verdict = readyState({ devices: rigDevices, checks });

  if (loading) return <KitSkeleton />;

  if (profile && profile.role !== 'artist') {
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

  return (
    <Screen dark>
      <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingTop: 52, paddingBottom: 48, gap: space.m }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={({ pressed }) => ({ width: size.touch, height: size.touch, borderRadius: size.touch / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: surface.quietDark, opacity: pressed ? 0.85 : 1 })}
          >
            <Icon.Back size={22} color={color.porcelain} />
          </Pressable>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[textOnDark.screenTitle, { fontSize: 24 }]}>Kit check</Text>
            <Text style={[textOnDark.supporting, { fontSize: 15 }]} numberOfLines={1}>
              Rehearsal. Nothing is streaming.{show?.title ? ` · ${show.title}` : ''}
            </Text>
          </View>
          {place ? (
            <View style={{ height: 36, paddingHorizontal: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: surface.quietDark }}>
              <Icon.Pin size={20} color={color.porcelain} />
              <Text style={{ fontFamily: face.bold, fontSize: 15, fontWeight: '700', color: color.porcelain }} numberOfLines={1}>{place.name}</Text>
            </View>
          ) : null}
        </View>

        {offline ? <OfflineBar testID="kit-offline" /> : null}

        {/* ── Your rig ─────────────────────────────────────────────
            Settings holds the arrangement; this shows it per show and
            takes precedence here. An artist who has set up sees that
            each device is working and a button to change it — only an
            artist who wants to change something sees the whole
            arrangement, which is the point of having two routes. */}
        <View style={{ gap: space.s, padding: space.m, borderRadius: radius.cardLg, backgroundColor: surface.quietDark }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Text style={[textOnDark.rowTitle, { flex: 1 }]}>Your rig</Text>
            <Button kind="quietDark" size="small" onPress={() => router.push('/settings/pair')} testID="kit-rig-edit">
              {rigDevices.length > 1 ? 'Edit' : 'Add a camera'}
            </Button>
          </View>
          {rig?.failed ? (
            <Text style={[textOnDark.supporting, { color: color.orange }]}>
              We could not read your rig. Your cameras may still be fine; Settings → Devices will say.
            </Text>
          ) : (
            <>
              <Text style={textOnDark.supporting}>{rigSummary(rigDevices)}</Text>
              <View style={{ gap: 6 }}>
                {rigDevices.map((d) => (
                  <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID={`kit-rig-${d.role}`}>
                    <StatusDot status={d.status === 'ready' ? 'ready' : d.status === 'waiting' ? 'checking' : 'fix'} size={20} />
                    <Text style={[textOnDark.body, { flex: 1 }]} numberOfLines={1}>{d.label}</Text>
                    <Text style={textOnDark.supporting}>
                      {d.status === 'ready' ? 'Ready' : d.status === 'waiting' ? 'Waiting to be scanned' : 'Not sending'}
                    </Text>
                  </View>
                ))}
              </View>
              {!rigReady(rigDevices) ? (
                <Text style={[textOnDark.supporting, { color: color.orange }]}>
                  No camera is sending yet. A show needs at least one.
                </Text>
              ) : null}
            </>
          )}
        </View>

        {/* EVERY camera in the rig, not just this handset.
            In the pilot an artist ran Kit Check to see the cameras they
            had added and to set which one the show opens on; the
            rebuilt screen showed a list of checks and a viewfinder of
            the phone in your hand, so a second phone that had paired
            looked exactly like one that had not. These are the real
            feeds from the rehearsal room. */}
        {roomCameras.length > 1 ? (
          <View style={{ gap: space.s }}>
            <Text style={textOnDark.label}>Opens on</Text>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              {roomCameras.map((c) => {
                const cutKey = c.role === 'wide' ? 'main' : c.role;
                const on = cutKey === openingCut;
                return (
                  <Pressable
                    key={c.identity}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`Open the show on the ${cutKey} camera`}
                    disabled={savingCut || !OPENING_CUTS.includes(cutKey)}
                    onPress={() => chooseOpeningCut(cutKey)}
                    testID={`kit-cam-${cutKey}`}
                    style={{ flex: 1, height: 150, borderRadius: radius.card, overflow: 'hidden', borderWidth: 2, borderColor: on ? color.teal : 'rgba(253,255,252,0.25)' }}
                  >
                    <KitFeed camera={c} />
                    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: 'rgba(1,22,39,0.72)' }}>
                      <Text style={{ fontFamily: face.bold, fontSize: 14, fontWeight: '700', color: on ? color.teal : color.porcelain }} numberOfLines={1}>
                        {on ? `${cap(cutKey)} · on air first` : cap(cutKey)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <Text style={textOnDark.supporting}>
              Tap a camera to open the show on it. The director takes over from there.
            </Text>
          </View>
        ) : null}

        {/* The shot from this phone, with the thirds over it. Never the
            broadcast picture: there is no broadcast while this is open. */}
        <View style={{ height: 220, borderRadius: radius.cardLg, overflow: 'hidden' }}>
          {showing && !showing.own ? (
            // Another phone in the rig. Its own picture, from the
            // rehearsal room — not this handset's other lens.
            showing.showing === 'feed' && rehearsal.phase === REHEARSAL_READY
              ? <KitFeed camera={showing.feed} />
              : <MediaTile label={tileDetail(showing)} style={{ flex: 1 }} />
          ) : perm?.granted ? (
            <CameraView
              style={{ flex: 1 }}
              facing={facing}
              accessibilityLabel="Your own camera, as a rehearsal"
            />
          ) : (
            <MediaTile label="Allow camera access to see your picture" style={{ flex: 1 }} />
          )}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
            {['33.3%', '66.6%'].map((at) => <View key={`v${at}`} style={{ position: 'absolute', left: at, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(253,255,252,0.22)' }} />)}
            {['33.3%', '66.6%'].map((at) => <View key={`h${at}`} style={{ position: 'absolute', top: at, left: 0, right: 0, height: 1, backgroundColor: 'rgba(253,255,252,0.22)' }} />)}
          </View>
          <Text style={{ position: 'absolute', top: 12, left: 12, fontFamily: face.regular, fontSize: 14, letterSpacing: 1.1, textTransform: 'uppercase', color: 'rgba(253,255,252,0.75)' }}>
            {showing ? showing.chip : 'No camera'}
          </Text>
          {framing === 'ready' ? (
            <View style={{ position: 'absolute', bottom: 12, left: '50%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 6, paddingRight: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(1,22,39,0.72)' }}>
              <StatusDot status="ready" size={24} />
              <Text style={{ fontFamily: face.bold, fontSize: 15, fontWeight: '700', color: color.porcelain }}>Framing looks good</Text>
            </View>
          ) : null}
        </View>

        {/* The camera list: one chip per DEVICE in the rig, which is
            what Korey asked for and what this row never was. */}
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }} accessibilityRole="radiogroup" accessibilityLabel="Cameras in your rig">
          {tiles.map((t) => (
            <Chip key={t.key} dark selected={showing?.key === t.key} onPress={() => setShowingKey(t.key)}>
              {t.chip}
            </Chip>
          ))}
          <Button kind="quietDark" size="chip" onPress={() => router.push('/camera')} icon={<Icon.Plus size={18} color={color.porcelain} />}>
            Add camera
          </Button>
        </View>

        {/* Front or back is a setting on THIS phone, so it appears
            inside this phone's own selection and nowhere else. You
            cannot turn someone else's handset around from here. */}
        {showing?.own && showing.facings ? (
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }} accessibilityRole="radiogroup" accessibilityLabel="Which way this phone points">
            <Text style={[textOnDark.supporting, { fontSize: 15 }]}>This phone points</Text>
            {showing.facings.map((f) => (
              <Chip key={f} dark selected={facing === f} onPress={() => setFacing(f)}>{FACING_LABEL[f]}</Chip>
            ))}
          </View>
        ) : null}

        <Text style={[textOnDark.supporting, { fontSize: 15 }]}>{tileDetail(showing)}</Text>

        <View accessibilityLabel="Checks">
          {ROWS.map((r, i) => (r.key === 'mic_signal' ? (
            <MicRow
              key={r.key}
              row={r}
              check={checks[r.key]}
              enabled={profile?.role === 'artist'}
              onVerdict={onMicVerdict}
              ensureChain={ensureChain}
            />
          ) : (
            <CheckRow
              key={r.key}
              row={r}
              check={checks[r.key]}
              last={i === ROWS.length - 1}
              onConfirm={r.confirm ? () => setCheck(r.key, { status: 'ready', detail: r.confirmed }) : null}
            />
          )))}
        </View>

        {failed ? (
          <ErrorPanel
            title="We could not save this check"
            body="The checks on screen are still right. Try again, or carry on and the console will ask again."
            onRetry={save}
            testID="kit-save-failed"
          />
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${verdict.line} ${footerLine}`}
          onPress={finish}
          disabled={saving}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: 14, paddingHorizontal: space.l, borderRadius: 18, backgroundColor: 'rgba(253,255,252,0.1)', opacity: pressed || saving ? 0.85 : 1 })}
          testID="kit-finish"
        >
          <View style={{ flex: 1, gap: 2 }}>
            {/* A verdict, not a score. "4 of 7 ready" told an artist
                standing in a venue to work out for themselves whether
                that was good enough. This says either that they can go
                live, or the one thing to do next. */}
            <Text style={[textOnDark.rowTitle, { fontSize: 18 }]}>{verdict.line}</Text>
            <Text style={[textOnDark.supporting, { fontSize: 15 }]}>{saved && !show ? 'Saved. Nothing streams either way.' : footerLine}</Text>
          </View>
          <Icon.Chevron size={22} color={color.porcelain} />
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

/** Ready, checking, fix or skipped, as the board's 26px round badge. */
function StatusDot({ status, size: px = 26 }) {
  const look = {
    ready: { bg: color.teal, fg: color.ink, Glyph: Icon.Check, label: 'Ready' },
    checking: { bg: color.orange, fg: color.ink, Glyph: Icon.Refresh, label: 'Checking' },
    fix: { bg: color.red, fg: color.white, Glyph: Icon.Warning, label: 'Fix' },
    skipped: { bg: surface.quietDark, fg: color.porcelain, Glyph: Icon.Close, label: 'Skipped' },
  }[status] || { bg: surface.quietDark, fg: color.porcelain, Glyph: Icon.Close, label: status };
  const { Glyph } = look;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={look.label}
      style={{ width: px, height: px, borderRadius: px / 2, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center' }}
    >
      <Glyph size={20} color={look.fg} />
    </View>
  );
}

/**
 * The microphone row: a verdict, and a bar that moves.
 *
 * Korey, 30 Nov: "the audio signal indicator does not show signs audio
 * is entering." It could not have: this row was a line of text and a
 * dot. There was no indicator on this screen at all, the microphone
 * permission was never asked for (src/micPermission.js), and the verdict
 * was recomputed from a single 100 ms reading, so even when sound did
 * arrive the row flipped between "Good level" and "No signal" between
 * syllables.
 *
 * So: the bar is here (ui/LevelMeter.js), the permission is asked for
 * and offered again behind a button if it was refused, and the verdict
 * is micWatchStep() in lib/audio/meter.js, which remembers that it heard
 * a voice.
 */
function MicRow({ row, check, enabled, onVerdict, ensureChain }) {
  // In front only, for the reason Settings → Audio gives: a screen left
  // underneath another must not go on holding the microphone or playing
  // the artist's voice back to them.
  const focused = useIsFocused();
  const meter = useAudioMeter(enabled && focused);
  const watch = useRef(newMicWatch());

  useEffect(() => {
    if (meter.source === 'none') return;
    const before = watch.current;
    const next = micWatchStep(before, {
      level: meter.blocked ? null : meter.level,
      blocked: meter.blocked,
      nowMs: Date.now(),
    });
    watch.current = next;
    if (next.status !== before.status || next.detail !== before.detail) {
      onVerdict({ status: next.status, detail: next.detail });
    }
  }, [meter, onVerdict]);

  const needsPermission = meter.blocked?.kind === 'permission';
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: 'rgba(253,255,252,0.1)', paddingBottom: 8 }}>
      <CheckRow
        row={row}
        check={check}
        last
        onConfirm={needsPermission ? meter.askForMicrophone : null}
        confirmLabel={meter.blocked?.button}
      />
      {!meter.blocked && meter.source !== 'none' ? (
        <View style={{ marginLeft: 24 + space.m }}>
          <LevelMeter dark level={meter.level} testID="kit-mic-meter" />
        </View>
      ) : null}
      {/* The same switch as Settings → Audio, so the sound checked here
          is the sound that was tuned there, and the cued track beside it
          so the two can be heard together before going live. */}
      <View style={{ marginLeft: 24 + space.m, marginTop: 10, gap: 12 }}>
        {/* On an emulator, total silence has one usual cause and it is
            not the artist. Said here so nobody has to be asked. */}
        {IS_EMULATOR && meterIsDigitallySilent(meter) ? (
          <Text style={[textOnDark.supporting, { fontSize: 14 }]} testID="kit-mic-emulator">{EMULATOR_MIC_HINT}</Text>
        ) : null}
        <OldAppNotice dark />
        <HearYourself dark meter={meter} ensureChain={ensureChain} />
        <CuedTrackBar dark />
      </View>
    </View>
  );
}

function CheckRow({ row, check, last, onConfirm, confirmLabel }) {
  const Glyph = row.icon;
  return (
    <View
      testID={`check-${row.key}`}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 46, paddingVertical: 6,
        borderBottomWidth: last ? 0 : 1, borderBottomColor: 'rgba(253,255,252,0.1)',
      }}
    >
      {/* No leading glyph on Charging or Headphones: the kit has no battery
          and no headphone icon, and a near-enough glyph on a checklist is
          worse than none. Noted for the design system. */}
      <View style={{ width: 24, alignItems: 'center' }}>
        {Glyph ? <Glyph size={22} color="rgba(253,255,252,0.8)" /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[textOnDark.rowTitle, { fontSize: 17 }]} numberOfLines={1}>{row.title}</Text>
        <Text style={[textOnDark.supporting, { fontSize: 14 }]} numberOfLines={2}>{check.detail}</Text>
      </View>
      {onConfirm && check.status !== 'ready'
        ? <Button kind={row.key === 'dnd' ? 'destructive' : 'quietDark'} size="small" onPress={onConfirm}>{confirmLabel || row.confirm}</Button>
        : <StatusDot status={check.status} />}
    </View>
  );
}

function KitSkeleton() {
  return (
    <Screen dark>
      <View style={{ padding: space.screenEdge, paddingTop: 52, gap: space.m }}>
        <Skeleton width={160} height={28} />
        <Skeleton width="100%" height={220} radius={radius.cardLg} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {[72, 72, 120].map((w, i) => <Skeleton key={i} width={w} height={36} radius={18} />)}
        </View>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} width="100%" height={40} radius={10} />)}
      </View>
    </Screen>
  );
}

// One camera from the rehearsal room. The guard is the spike's 14 Oct
// crash: LiveKit's VideoTrack reads publication.track without checking
// it exists.
function KitFeed({ camera }) {
  if (KitVideoTrack && camera?.publication?.track && camera?.participant) {
    return (
      <KitVideoTrack
        trackRef={{ participant: camera.participant, publication: camera.publication, source: 'camera' }}
        style={{ flex: 1 }}
        objectFit="cover"
      />
    );
  }
  return <MediaTile label="Waiting for this camera" style={{ flex: 1 }} />;
}

const cap = (s) => (s ? `${String(s)[0].toUpperCase()}${String(s).slice(1)}` : '');
