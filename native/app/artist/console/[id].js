// Console.dc.html — the screen an artist holds while they play.
//
// The board, top to bottom: the LIVE pill with the clock and the viewer
// count, the director button; your own camera in a small window top right;
// what viewers are seeing filling the screen; the last few comments; the
// four actions — Prompt, Vote, Cuts, Fix — and the press-and-hold to end.
//
// Cuts is the one the board draws as a button with nothing behind it. The
// panel exists only on TabletConsole.dc.html, as four tiles (Main, Side,
// Close, B-roll) with the live one bordered teal, so the sheet here is
// built from that row and the rules in lib/liveCuts.js. Taking a cut by
// hand leaves Auto; the director button says which is in charge.
//
// Everything it calls is the API the web console calls, so the two cannot
// drift: /console on open, /tick while live, /go-live, /end, /look.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Pressable, ScrollView, AppState, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '../../../src/ui/Text';
import { useLocalSearchParams, router } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import {
  Screen, MediaTile, Sheet, Button, Badge, Field, ErrorPanel, LiveNotice, OwnCameraView, Stage, Icon,
  color, space, radius, surface, textOnDark, text, face, gradient, useKeyboardCover,
} from '../../../src/ui';
import { api } from '../../../src/api';
import { supabase, useSession } from '../../../src/session';
import { useOwnCamera, OWN_CAMERA_LIVE } from '../../../src/ownCamera';
import { LOOK_CHOICES } from '@loud/lib/direction.js';
import { describeTransport } from '@loud/lib/audio/tracks.js';
import { useBackingTrack } from '../../../src/backingTrack';
import { CueFollower } from '../../../src/cueFollow';
import { TrackReadout } from '../../../src/TrackReadout';
import { showOrientation } from '@loud/lib/orientation.js';
import { mergeComments, newestCommentId } from '@loud/lib/chatMerge.js';
import { showCues, cueProgramChange, musicMs } from '@loud/lib/cueTake.js';
import { techniqueChange } from '@loud/lib/techniques.js';
import { playheadMs } from '@loud/lib/audio/tracks.js';
import { useSoundFacts } from '../../../src/soundFacts';
import { validatePrompt } from '@loud/lib/showPrompts.js';
import { ChatBox } from '../../../src/chat/ChatBox';
import { ChatLine } from '../../../src/chat/ChatLine';
import { CUTS, cutAvailability, resolveCut, onAirLabel, directorLabel, rigFromRoom } from '@loud/lib/liveCuts.js';
import { lookFor, LOOK_CAMERAS, directing } from '@loud/lib/program.js';
import { cueChoiceBlocked, performLine } from '@loud/lib/director/performances.js';
import { PerformBar, PerformChoices } from '../../../src/console/PerformBar';
import { useProgram, useRoomRoles } from '../../../src/useProgram';
import { camerasInRoom } from '../../../src/ui/Stage';
import { useGroupStage } from '../../../src/group/useGroupStage';
import { useGroupVoices } from '../../../src/group/voices';
import { GroupStagePanel } from '../../../src/group/GroupStagePanel';
import { ControllerPage } from '../../../src/console/ControllerPage';
import { bottomAboveKeyboard } from '@loud/lib/keyboardSpace.js';
import { report } from '../../../src/report';
import { FloatPressable, glow, overPicture } from '../../../src/ui/Float';

const TICK_MS = 4000;
// app/api/viewer/comments/route.js truncates at 500; stopping the field
// there means the artist never loses the end of a sentence they typed.
const COMMENT_MAX = 500;

const HOLD_MS = 1500;
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function Console() {
  useKeepAwake();
  const { id } = useLocalSearchParams();
  const { session, loading, accessToken } = useSession();
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(null);
  const [comments, setComments] = useState([]);
  const [comment, setComment] = useState('');
  // The emoji pane needs the width of the screen, so the chat block
  // widens while it is open.
  const [chatPane, setChatPane] = useState(false);
  const [sending, setSending] = useState(false);
  const [hideComments, setHideComments] = useState(false);
  // How much of the screen the keyboard covers. The chat box sits 216
  // above the bottom, over the buttons; a keyboard is taller than that
  // and used to cover the box the artist was typing into (Korey, 2 Dec,
  // point 8). It now rides just above the keyboard.
  const kb = useKeyboardCover();
  useEffect(() => { if (kb.cover > 0) report('keyboard', { screen: 'console', cover: kb.cover }, id); }, [kb.cover, id]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);      // 'live' | 'end' | 'look'
  const [sheet, setSheet] = useState(null);    // 'cuts' | 'look' | 'prompt' | 'track'
  // The backing track. The transport is shared with the web
  // (@loud/lib/audio/tracks.js); the samples are mixed into the
  // published audio inside the native vocal chain, which is why cueing
  // one here reaches the broadcast rather than just the artist's ears.
  const backing = useBackingTrack();
  // The sound facts of this show (native/src/soundFacts.js). A ref, because the heartbeat and the cuts need to reach it.
  const soundRef = useRef(null);
  const [promptText, setPromptText] = useState('');
  const [voteOptions, setVoteOptions] = useState(['', '']);
  const [promptBusy, setPromptBusy] = useState(false);
  const [promptError, setPromptError] = useState(null);
  const [sentNote, setSentNote] = useState(null);
  const [holdPct, setHoldPct] = useState(0);
  // The server has stopped recognising this phone's sign-in (it answers
  // 401). Until 1 December nothing said so: the console went quiet and
  // End show "did not work".
  const [signedOut, setSignedOut] = useState(false);
  const signInAgain = useCallback(async () => {
    try { await supabase().auth.signOut({ scope: 'local' }); } catch { /* already gone */ }
    // Straight back here once they are in.
    router.replace(`/login?next=${encodeURIComponent(`/artist/console/${id}`)}`);
  }, [id]);
  const [now, setNow] = useState(Date.now());
  // The camera the artist chose in Kit Check, applied once when the
  // console first learns it. Before this every show opened on Main, so
  // an artist whose opening shot was the close camera had to cut to it
  // in front of an audience. Applied once, not on every poll: after
  // that the cut is whatever the director or the artist has made it.
  const openedOn = useRef(false);
  const [refused, setRefused] = useState(null);
  // Which camera the look sheet is choosing for: 'all', or one camera.
  const [lookCamera, setLookCamera] = useState('all');
  // ── PERFORM AND CONTROL, SIDE BY SIDE ───────────────────────
  // Korey, 2 Dec, point 5: "where main camera is also a controller,
  // then a swipe right should introduce this controller screen, while a
  // swipe left back takes artist to the performer screen." The
  // controller is the page to the left of the performer screen: a swipe
  // to the right brings it in, a swipe to the left goes back. The
  // console opens on the performer screen.
  const { width: screenW } = useWindowDimensions();
  const pager = useRef(null);
  const [page, setPage] = useState('perform');       // 'control' | 'perform'
  const goTo = useCallback((which) => {
    setPage(which);
    try { pager.current?.scrollTo({ x: which === 'control' ? 0 : screenW, animated: true }); } catch { /* the pager has gone */ }
  }, [screenW]);
  const holdRef = useRef(null);
  const lastComment = useRef(0);

  const show = data?.show;
  const live = Boolean(tick?.live ?? (show?.actual_started_at && !show?.actual_ended_at));
  // Korey, 20 Dec: "implement the sound facts beside each decision."
  // Measured on this phone while it performs: the level of the voice,
  // whether it is present, where its phrases start and end, how busy it is.
  const sound = useSoundFacts({ active: live });
  const backingRef = useRef(backing); backingRef.current = backing;
  useEffect(() => {
    const track = () => {
      const b = backingRef.current; const hash = b?.rowHash || null;
      if (!hash) return null;
      const t = b.transport || {};
      return { hash, playing: t.state === 'playing', position_ms: Math.max(0, Math.round(musicMs(playheadMs(t), b.delayMs))) };
    };
    soundRef.current = { report: () => sound.report(track()), now: () => sound.now(track()), kept: sound.kept };
    return () => { soundRef.current = null; };
  }, [sound]);
  const orientation = showOrientation(show);
  // A group show (docs/GROUP_SHOW.md): three to ten artists, each their
  // own picture, and this artist is the host. `versus` below means
  // "more than one artist": everything it switches off for two artists
  // (the Perform bar, the director's cuts) is off for ten as well.
  const group = show?.performance_mode === 'group';
  const versus = show?.performance_mode === 'versus' || group;


  // The artist's phone IS the main camera. It joins the show's own room
  // through /api/performer/join-show, the route the web performer uses,
  // which enforces the window server-side. Without this the room is
  // empty: nothing to compose, nothing to broadcast, and no preview.
  const ownCamera = useOwnCamera({
    showId: id,
    accessToken,
    enabled: Boolean(accessToken && show?.id),
    orientation,
  });

  // What the Cuts sheet can offer: the rig as the console route reports it (lib/rigCameras.js), plus
  // the phone in the artist's hand. Main is this phone unless a paired
  // camera already holds that role: the server knows about pairings and
  // cannot know whether this handset is publishing, so the two are
  // merged here rather than guessed at either end. null — not {} —
  // means the server could not read the pairings, and then the old
  // single-camera assumption is the kinder answer.
  const serverCameras = data?.cameras ?? { main: { live: true } };

  // ── WHAT IS ON AIR ──────────────────────────────────────────
  // The server keeps it (lib/program.js). This phone asks for a change
  // and shows what the server holds, so a cut made here, on a laptop or
  // by a second person is the same cut on every screen. Until 2 December
  // the camera on air was this screen's own state, sent up with every
  // heartbeat, and two consoles on one show overwrote each other.
  const room = ownCamera.session?.room || null;
  // The host's stage in a group show, and who this phone hears.
  const groupStage = useGroupStage({ showId: id, accessToken, enabled: Boolean(group && accessToken), room });
  const [stageNotice, setStageNotice] = useState(null);
  useGroupVoices(room, { enabled: group, mySeat: data?.slot || 'a', view: groupStage.stage?.view || 'conversation', sound: groupStage.stage?.sound || 'performer' });
  const groupInRoom = group ? [...new Set(camerasInRoom(room).map((c) => c.slot || 'a'))] : [];
  const { program, showLook, refused: programRefused, clearRefused, change, hear } = useProgram({
    showId: id, accessToken, room, initial: data?.program || null, initialLook: data?.show?.look || null,
    getAudio: () => soundRef.current?.now() || null,
  });
  const cut = program.cut;
  const mode = program.mode;

  // The cameras the Cuts sheet can offer. In the room, the room is the
  // truth about which are sending; the server's list, read once when the
  // console opened, only says which have ever been paired.
  const inRoomAll = useRoomRoles(room, rolesInRoom);
  const inRoom = inRoomAll[data?.slot || 'a'] || NO_ROLES;
  const cameras = rigFromRoom(serverCameras, room ? inRoom : null);
  if (!room && !cameras.main && ownCamera.phase === OWN_CAMERA_LIVE) cameras.main = { live: true, own: true };

  // The camera chosen in Kit Check, asked for once, before the show
  // starts and only if nobody has cut yet. Asked as the director would,
  // so it does not leave Auto.
  useEffect(() => {
    const want = data?.direction?.openingCut;
    if (openedOn.current || !want || !data || show?.actual_started_at) return;
    openedOn.current = true;
    if (program.seq === 0 && want !== program.cut) change({ take: want }, 'cue');
  }, [data, show, program.seq, program.cut, change]);
  const brollCount = data?.brollCount ?? 0;
  const rows = cutAvailability({ cameras, brollCount, settings: data?.direction || null });

  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session]);
  useEffect(() => { const sub = AppState.addEventListener('change', () => {}); return () => sub.remove(); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const load = useCallback(async () => {
    if (!accessToken || !id) return;
    const r = await api(`/api/artist/shows/${id}/console`, { accessToken });
    if (r.status === 401) { setSignedOut(true); return; }
    if (!r.ok) { setErr(r.data?.error || 'We could not open the console.'); return; }
    setSignedOut(false);
    setData(r.data);
  }, [accessToken, id]);
  useEffect(() => { load(); }, [load]);

  // The heartbeat: it keeps the broadcast delivering and carries the cut
  // on air, so the composed frame and the egress log agree with the sheet.
  useEffect(() => {
    if (!accessToken || !show) return undefined;
    let stop = false;
    const beat = async () => {
      if (stop) return;
      // v: 2 says "this app cuts through the programme route". The
      // heartbeat keeps the show alive and no longer says what is on air.
      const r = await api(`/api/artist/shows/${id}/tick`, {
        method: 'POST', accessToken,
        // With the sound facts of the last few seconds (20 Dec): what the
        // voice is doing now, and about every twenty seconds a chunk of
        // half-second bins. Numbers only: no audio leaves this phone.
        body: { v: 2, healthy: { a: true, b: true }, audio: soundRef.current?.report() || undefined },
      });
      if (r.ok && r.data?.audioKept) soundRef.current?.kept(r.data.audioKept);
      if (!stop && r.ok) { setTick(r.data); hear(r.data?.program); }
      // The server no longer knows this phone's sign-in. The camera and
      // the sound carry on (they hold their own pass into the room), but
      // nothing on this screen can reach the server until the artist
      // signs in again, and they need telling.
      if (!stop && r.status === 401) setSignedOut(true);
      const c = await api(`/api/viewer/comments?show=${id}&after=${lastComment.current}`);
      if (!stop && c.ok && c.data?.comments?.length) {
        setComments((prev) => mergeComments(prev, c.data.comments, 40));
        lastComment.current = newestCommentId(lastComment.current, c.data.comments);
      }
    };
    beat();
    const t = setInterval(beat, TICK_MS);
    return () => { stop = true; clearInterval(t); };
  }, [accessToken, show?.id, id, hear]);

  // A camera dropping needs nothing done here. The picture falls back
  // to the main camera wherever it is drawn (onAirCamera), the programme
  // still says which camera was asked for, and it is back on air the
  // moment it returns.

  function takeCut(requested) {
    clearRefused();
    if (requested === 'auto') { setRefused(null); change({ mode: 'auto' }); Haptics.selectionAsync().catch(() => {}); return; }
    const r = resolveCut({ current: cut, requested, mode, cameras, brollCount, settings: data?.direction || null });
    if (r.refused) {
      setRefused(r.refused);
      report('cut_refused', { asked: requested, why: r.refused, inRoom: Object.keys(inRoom).join(',') }, id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    setRefused(null);
    change({ take: r.role });
    Haptics.selectionAsync().catch(() => {});
  }

  // ── THE TRACK'S CUE SHEET ───────────────────────────────────
  // The cuts the artist cued for this backing track (app/artist/cues.js,
  // Korey 1 Dec point 7). With the director on Auto the picture follows
  // them while the track plays. A cut to a camera that is not there is
  // skipped and whatever is on air stays on air (lib/liveCuts.js rule
  // 1). It does not make the director Manual: only a hand on a camera
  // does that, and then the sheet waits until Auto.
  const trackHash = backing.rowHash || null;
  const [sheetCues, setSheetCues] = useState([]);
  useEffect(() => {
    setSheetCues([]);
    if (!accessToken || !trackHash) return undefined;
    let stop = false;
    api(`/api/cue-sheets?track_hash=${trackHash}`, { accessToken }).then((r) => {
      if (!stop && r.ok) setSheetCues(showCues(r.data?.sheet));
    }, () => {});
    return () => { stop = true; };
  }, [accessToken, trackHash]);
  const followRef = useRef(null);
  followRef.current = (cue) => {
    // The sheet cuts only a performance that was given to it (20 Dec, lib/program.js `directing`).
    if (directing(program) !== 'cue' || !cue) return;
    const role = cue.slot_role;
    const r = resolveCut({ current: cut, requested: role, mode, cameras, brollCount, settings: data?.direction || null });
    // A cut to a camera that is not there is skipped, and so are the
    // technique and the look that went with it.
    if (r.refused) return;
    // Asked as a cue, so following the sheet does not leave Auto. The
    // look goes in the same request as the cut (lib/cueTake.js).
    const ask = cueProgramChange({ ...cue, slot_role: r.role });
    if (r.role === cut) delete ask.take;
    if (ask.take || ask.look) change(ask, 'cue');
    // ── THE CUE'S TECHNIQUE (14 Dec) ───────────────────────────
    // Done by the camera the cue cut to. This phone's own lens when the
    // cue is for the camera in the artist's hand; otherwise the paired
    // phone of that kind, asked through the server like any press on
    // the controller. Never waited for and never allowed to stop the
    // show: a move that cannot be done is simply not done.
    if (!cue.technique) return;
    // Which cut this phone's own camera holds: Main, unless a paired
    // phone was added as Main (lib/player/liveRoomRules.js rolesInRoom).
    const me = room?.localParticipant?.identity;
    const ownRole = (room && me ? camerasInRoom(room).find((c) => c.identity === me)?.role : null) || 'main';
    const own = r.role === ownRole;
    if (own) {
      const s = ownCamera.session;
      if (!s || typeof s.move !== 'function') return;
      let made = null;
      try { made = techniqueChange(cue.technique, { limits: s.zoomLimits(), zoom: s.shot?.zoom ?? 1 }); } catch { made = null; }
      if (made?.change?.move) s.move(made.change.move).catch(() => {});
      else if (made?.change?.zoom) s.setZoom(made.change.zoom).catch(() => {});
      return;
    }
    api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'control', role: r.role, technique: cue.technique, via: 'cue', audio: soundRef.current?.now() || undefined } }).catch(() => {});
  };
  const followCue = useCallback((cue) => followRef.current?.(cue), []);

  async function goLive() {
    setBusy('live'); setErr(null);
    const r = await api(`/api/artist/shows/${id}/go-live`, { method: 'POST', accessToken });
    setBusy(null);
    if (!r.ok) { setErr(r.data?.error || 'We could not start the broadcast.'); return; }
    // The show starts even when the recorder could not: say so once,
    // rather than letting the artist find out after the show that there
    // is nothing to post.
    if (r.data?.recording === false) {
      // Two different failures, and an artist needs to tell them apart:
      // nothing is going out at all, versus going out but not kept.
      // Watched on Loudentify (lib/delivery.js): viewers are in the room
      // the artist is in, so no YouTube target is not a fault.
      setErr(r.data?.targets || r.data?.youtube === false
        ? 'Your show is live, but it is not being recorded. Nothing to do now. Finish the show, and tell us afterwards.'
        : 'Your show is live here, but nothing is reaching YouTube. Nobody can watch yet. Check Settings → YouTube, then end and rebook.');
    }
    await load();
  }

  // A look, for every camera or for one (Korey, 2 Dec: "changing looks
  // for camera feeds"). It goes through the programme, so the room is
  // told and every screen drawing the show changes with it.
  async function setLook(look) {
    setBusy('look');
    const r = await change({ look: { camera: lookCamera, ...look } });
    setBusy(null);
    if (!r.ok) setErr(r.refused || 'We could not change the look. Your show is not affected.');
  }

  // The artist posting into their own show. Failures land in the same
  // notice as everything else rather than a silent no-op, because a
  // comment that does not appear looks like the audience ignoring you.
  async function sendComment() {
    const body = comment.trim();
    if (!body || sending) return;
    setSending(true);
    const r = await api('/api/viewer/comments', { method: 'POST', accessToken, body: { showId: id, body } });
    setSending(false);
    if (!r.ok) { setErr(r.data?.error || 'We could not send that comment.'); return; }
    setComment('');
    // Show it at once rather than waiting for the next poll: the artist
    // typed it, so the slowest thing on screen should not be their own
    // words coming back.
    if (r.data?.comment) {
      lastComment.current = newestCommentId(lastComment.current, r.data.comment);
      setComments((prev) => mergeComments(prev, r.data.comment, 40));
    }
  }

  // A question for viewers. `asVote` adds the answers they choose from.
  //
  // Until 1 December this sent kind 'question', a word the server has
  // never known: it accepts 'text' (viewers type an answer) and 'choice'
  // (viewers pick one). Every prompt was refused, and the screen said
  // only "We could not send that", so the button looked dead. Staging
  // held no prompt at all when Korey reported it. The Vote button opened
  // this same sheet with no way to give answers, so it could not have
  // worked either.
  async function pushPrompt(asVote) {
    const body = promptText.trim();
    if (!body || promptBusy) return;
    const options = asVote ? voteOptions.map((o) => o.trim()).filter(Boolean) : [];
    const refused = validatePrompt({ kind: asVote ? 'choice' : 'text', body, options });
    if (refused) { setPromptError(refused); return; }
    setPromptBusy(true); setPromptError(null);
    const r = await api('/api/show-prompts', { method: 'POST', accessToken, body: { room: show.room_name, kind: asVote ? 'choice' : 'text', body, options, source: 'composed' } });
    setPromptBusy(false);
    if (!r.ok) { setPromptError(r.data?.error || 'We could not send that to viewers. Try again.'); return; }
    setPromptText(''); setVoteOptions(['', '']); setSheet(null);
    // Said quietly and briefly. The console's notice panel is for things
    // that went wrong and stays until dismissed; good news should not
    // cover a third of a live screen.
    setSentNote(asVote ? 'Your vote is on viewers\u2019 screens' : 'Your question is on viewers\u2019 screens');
    setTimeout(() => setSentNote(null), 5000);
  }

  function holdStart() {
    const started = Date.now();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    holdRef.current = setInterval(async () => {
      const pct = Math.min(100, ((Date.now() - started) / HOLD_MS) * 100);
      setHoldPct(pct);
      if (pct >= 100) {
        clearInterval(holdRef.current); holdRef.current = null; setHoldPct(0);
        setBusy('end');
        const r = await api(`/api/artist/shows/${id}/end`, { method: 'POST', accessToken });
        setBusy(null);
        if (r.ok) router.replace(`/artist/post-show/${id}`);
        else if (r.status === 401) setSignedOut(true);
        else setErr(r.data?.error || 'We could not end the show. Try the hold again.');
      }
    }, 50);
  }
  function holdEnd() {
    if (holdRef.current) { clearInterval(holdRef.current); holdRef.current = null; }
    setHoldPct(0);
  }

  if (loading || !data) {
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.xl, gap: space.m }}>
          {signedOut
            ? <ErrorPanel title="You have been signed out" body="This phone is no longer signed in, so the console cannot open. Sign in again and come back to your show." retryLabel="Try again" onRetry={load} backLabel="Sign in again" onBack={signInAgain} testID="console-signed-out" />
            : err
              ? <ErrorPanel title="We could not open the console" body={err} onRetry={load} backLabel="Back to your profile" onBack={() => router.replace('/profile')} />
              : <Text style={textOnDark.body}>Opening the console…</Text>}
        </View>
      </Screen>
    );
  }

  const delivery = tick?.delivery?.state || show.delivery_state;
  const elapsed = show.actual_started_at ? now - Date.parse(show.actual_started_at) : 0;
  const viewers = tick?.viewers ?? 0;
  // The look the sheet is showing: the chosen camera's own, or the show's.
  const lookNow = lookCamera === 'all' ? (showLook || show.look || { lut: 'none', strength: 1 }) : lookFor(program, lookCamera, showLook || show.look);
  const lookKey = lookNow?.lut || 'none';

  return (
    <Screen dark keyboard={false}>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // A sheet is over the whole screen: the pages do not move under it.
        scrollEnabled={!sheet && kb.cover === 0}
        contentOffset={{ x: screenW, y: 0 }}
        onLayout={() => { if (page === 'perform') { try { pager.current?.scrollTo({ x: screenW, animated: false }); } catch { /* not ready */ } } }}
        onMomentumScrollEnd={(e) => setPage(e.nativeEvent.contentOffset.x < screenW / 2 ? 'control' : 'perform')}
        style={{ flex: 1 }}
        // The pages are as tall as the screen: the performer screen
        // places everything by its distance from an edge and has no
        // height of its own to give.
        contentContainerStyle={{ height: '100%' }}
        testID="console-pager"
      >
        {/* The controller, to the left. Drawn only while it is the page
            in front: it holds a view of every camera, and so does the
            performer screen, and a phone should not draw both. */}
        <View style={{ width: screenW, height: '100%' }}>
          {page === 'control' ? (
            <ControllerPage
              room={room}
              slot={data?.slot || 'a'}
              program={program}
              showLook={showLook || show.look || null}
              change={change}
              rows={rows}
              width={screenW}
              onDone={() => goTo('perform')}
              perform={live && !versus ? { cameras: Object.values(cameras).filter((c) => c?.live).length, cueBlocked: ownCamera.elsewhere ? null : cueChoiceBlocked({ cues: sheetCues.length, trackLoaded: Boolean(trackHash) }) } : null}
              showId={id}
            />
          ) : null}
        </View>

        {/* The performer screen. */}
        <View style={{ width: screenW, height: '100%' }} testID="perform-page">
      {/* What viewers are seeing — the picture, not a description of it.
          Every camera in the show is already on this phone (the join
          token carries canSubscribe), so composing them the way the
          broadcast composes them needs no server. Solo fills the screen;
          versus splits, and the small window is the other artist, which
          is the only thing a small window was ever for. */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
        {page === 'perform' ? <Stage room={room} cut={cut} versus={versus && !group} group={group} view={groupStage.stage?.view || 'conversation'} orientation={show.orientation || 'portrait'} slot={data?.slot || 'a'} program={program} showLook={showLook || show.look || null} showId={id} /> : null}
      </View>

      {/* The label stays, over the picture rather than instead of it. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 160, alignItems: 'center', gap: 2 }}>
        <Text style={{ fontFamily: face.regular, fontSize: 14, letterSpacing: 1.1, textTransform: 'uppercase', color: 'rgba(253,255,252,0.85)', textShadowColor: 'rgba(1,22,39,0.8)', textShadowRadius: 6 }}>
          {live ? onAirLabel(room && cut !== 'broll' && !inRoom[cut] ? 'main' : cut) : 'Not live yet'}
        </Text>
        <Text style={{ fontFamily: face.regular, fontSize: 14, color: 'rgba(253,255,252,0.7)', textShadowColor: 'rgba(1,22,39,0.8)', textShadowRadius: 6 }}>
          {live ? `${orientation === 'landscape' ? 'Landscape' : 'Portrait'} · ${delivery || 'starting'}` : 'Your broadcast starts when you do'}
        </Text>
      </View>

      {/* Top bar */}
      <View style={{ position: 'absolute', left: space.m, right: space.m, top: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {live ? <Badge kind="live" /> : <Badge kind="soon">READY</Badge>}
        <Text style={{ fontFamily: face.bold, fontSize: 17, fontWeight: '700', color: color.porcelain }}>{clock(elapsed)}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(1,22,39,0.6)' }}>
          <Icon.Eye size={16} color={color.porcelain} />
          <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.porcelain }}>{viewers}</Text>
        </View>
        <View style={{ flex: 1 }} />
        {/* Follows the playhead and takes each cue as the track reaches
            it. It draws nothing, and is its own component so the track's
            position does not redraw the console four times a second. */}
        <CueFollower key={trackHash || 'none'} cues={sheetCues} mode={directing(program) === 'cue' ? 'auto' : 'manual'} onTake={() => {}} onCue={followCue} delayMs={backing.delayMs} />
        <FloatPressable
          accessibilityRole="button"
          accessibilityState={{ selected: mode === 'manual' }}
          accessibilityLabel={sheetCues.length && mode === 'auto' ? `${directorLabel(mode)}, following your cuts` : directorLabel(mode)}
          onPress={() => takeCut(mode === 'auto' ? cut : 'auto')}
          testID="director"
          style={{ height: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, ...glow(mode === 'manual' ? 'teal' : 'porcelain', { radius: 12, strong: mode === 'manual' }) }}
        >
          <Icon.Sparkle size={16} color={color.porcelain} />
          <Text style={{ fontFamily: face.bold, fontSize: 15, fontWeight: '700', color: color.porcelain }}>
            {directorLabel(mode)}
          </Text>
        </FloatPressable>
      </View>

      {/* The way to the controller for anyone who does not find the
          swipe: a tab at the left edge, where the page comes in from. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open the controller"
        onPress={() => goTo('control')}
        testID="open-controller"
        style={{ position: 'absolute', left: 0, top: 104, minHeight: 56, width: 44, borderTopRightRadius: 12, borderBottomRightRadius: 12, boxShadow: '0px 0px 12px 0px rgba(253,255,252,0.35), inset 0px 0px 12px 0px rgba(253,255,252,0.25)', alignItems: 'center', justifyContent: 'center', gap: 2 }}
      >
        <Icon.Camera size={20} color={color.porcelain} />
        <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 10, color: color.porcelain }}>DESK</Text>
      </Pressable>

      {/* Perform, and End performance (Korey, 20 Dec): a song inside the
          show. Beside the desk tab, in the one row that is free between
          the top bar and the on-air label on the smallest phone. Not in
          a Versus, which has its own Perform; and not while this phone
          is not the one performing (signed out, running on another
          device, reconnecting, camera not up), when that row holds the
          notice saying so: the desk page has the same button. */}
      {live && !versus && !signedOut && !ownCamera.elsewhere && !ownCamera.rejoining && ownCamera.phase === OWN_CAMERA_LIVE ? (
        <PerformBar
          program={program}
          cameras={Object.values(cameras).filter((c) => c?.live).length}
          cueBlocked={cueChoiceBlocked({ cues: sheetCues.length, trackLoaded: Boolean(trackHash) })}
          onAsk={() => setSheet('perform')}
          onStart={(direction) => { clearRefused(); change({ perform: 'start', direction }); Haptics.selectionAsync().catch(() => {}); }}
          onEnd={() => { change({ perform: 'end' }); Haptics.selectionAsync().catch(() => {}); }}
          compact
          style={{ position: 'absolute', left: 56, right: space.m, top: 104 }}
        />
      ) : null}

      {/* Your own camera — the real one. This tile used to be an empty
          MediaTile, and the artist's phone never joined the room at all,
          so a solo artist's show had no camera in it and nothing to
          compose. */}
      {/* A show with a picture and no sound is a bad show, and the
          artist should hear about it while they can still fix it. */}
      {ownCamera.phase === OWN_CAMERA_LIVE && !ownCamera.audio ? (
        <View style={{ position: 'absolute', right: space.m, top: 236, width: 96, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 8, backgroundColor: color.red }}>
          <Text style={{ fontFamily: face.bold, fontSize: 11, fontWeight: '700', color: color.white, textAlign: 'center' }}>NO SOUND</Text>
        </View>
      ) : null}

      {/* This phone has been signed out while the show is on. The show
          itself carries on; the console cannot reach the server. */}
      {signedOut ? (
        <Pressable accessibilityRole="button" onPress={signInAgain} testID="signed-out" style={{ position: 'absolute', left: space.m, right: space.m, top: 100, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: color.red, justifyContent: 'center', gap: 2 }}>
          <Text style={{ fontFamily: face.bold, fontSize: 16, fontWeight: '700', color: color.white }}>You have been signed out on this phone</Text>
          <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.white }}>Your show is still live. Tap to sign in again. You come straight back here to control or end it.</Text>
        </Pressable>
      ) : null}

      {/* The show is being performed from another device of this artist
          (lib/performerSeat.js). This phone stays out of it, so there are
          never two main cameras and two microphones, and says so. */}
      {ownCamera.elsewhere ? (
        <View testID="elsewhere" style={{ position: 'absolute', left: space.m, right: space.m, top: 100, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: color.ink, gap: 8 }}>
          <Text style={{ fontFamily: face.bold, fontSize: 16, fontWeight: '700', color: color.porcelain }}>Your show is running on another device</Text>
          <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.porcelain }}>This phone is not sending a camera or sound. You can still cut, change the look and end the show from here.</Text>
          <Button kind="quietDark" size="medium" onPress={ownCamera.takeOver} testID="take-over">Perform from this phone instead</Button>
        </View>
      ) : null}

      {/* The connection dropped and is being put back. Said in words,
          because for those seconds nobody watching can see or hear. */}
      {ownCamera.rejoining ? (
        <View accessibilityLiveRegion="assertive" testID="rejoining" style={{ position: 'absolute', left: space.m, right: space.m, top: 100, minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: face.bold, fontSize: 15, fontWeight: '700', color: color.white, textAlign: 'center' }}>Reconnecting you to the show</Text>
        </View>
      ) : null}

      {/* In solo the stage IS this camera, so a thumbnail of it beside
          itself is the same picture twice. It stays while the camera is
          starting or has failed, because then the stage has nothing and
          this is where the reason is written. */}
      {versus || ownCamera.phase !== OWN_CAMERA_LIVE ? (
        <OwnCameraView
          camera={ownCamera}
          label="You"
          compact
          style={{ position: 'absolute', right: space.m, top: 100, width: 96, height: 128, borderRadius: 14, borderWidth: 2, borderColor: ownCamera.phase === OWN_CAMERA_LIVE ? color.teal : 'rgba(253,255,252,0.5)' }}
        />
      ) : null}

      {/* Comments */}
      <View ref={kb.ref} onLayout={kb.onLayout} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      {!hideComments ? (
        <View testID="console-chat" style={{ position: 'absolute', left: space.l, bottom: bottomAboveKeyboard(216, kb.cover), gap: space.sm, ...(chatPane || kb.cover > 0 ? { right: space.l, backgroundColor: 'rgba(1,22,39,0.9)', borderRadius: 16, padding: 8 } : { width: 280 }) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={textOnDark.label}>Comments</Text>
            <Button kind="quietDark" size="tiny" style={{ minHeight: 44 }} onPress={() => setHideComments(true)}>Hide</Button>
          </View>
          <ScrollView style={{ maxHeight: 92 }} showsVerticalScrollIndicator={false}>
            {comments.slice(-6).map((c) => (
              <ChatLine key={c.id} author={c.author} body={c.body} lines={2} />
            ))}
            {!comments.length ? <Text style={{ fontFamily: face.regular, fontSize: 16, color: 'rgba(253,255,252,0.6)' }}>No comments yet.</Text> : null}
          </ScrollView>
          {/* The artist could read the room and not answer it. The board
              draws comments as a feed, which is what a viewer's screen
              is; an artist's is a conversation, and half of one is worse
              than none — somebody asks a question in front of an
              audience and the person it is addressed to has no way to
              reply. Same route the viewer posts through, so one comment
              store and one set of hidden-word rules. */}
          <View style={{ marginHorizontal: -12 }}>
            <ChatBox
              value={comment}
              onChangeText={setComment}
              onSend={sendComment}
              sending={sending}
              maxLength={COMMENT_MAX}
              onPaneChange={setChatPane}
              onReact={async (emoji) => {
                const r = await api('/api/reactions', { method: 'POST', accessToken, body: { reactions: [{ show_id: id, emoji, room_name: show.room_name }] } });
                if (!r.ok) setErr('That reaction did not send.');
              }}
            />
          </View>
        </View>
      ) : (
        <View style={{ position: 'absolute', left: space.l, bottom: 216 }}>
          <Button kind="quietDark" size="tiny" style={{ minHeight: 44 }} onPress={() => setHideComments(false)}>Show comments</Button>
        </View>
      )}

      {refused || programRefused ? (
        <View style={{ position: 'absolute', left: space.l, right: space.l, bottom: 180, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: 12, backgroundColor: color.ink }}>
          <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.porcelain }} testID="cut-refused">{refused || programRefused}</Text>
        </View>
      ) : null}

      {/* The four actions */}
      {/* Spread across whatever width the phone has. At a fixed 68 wide
          with 18 between, five of them are 412 across, and on a phone
          360 wide the first and last ran off the sides. */}
      <View style={{ position: 'absolute', left: 6, right: 6, bottom: 108, flexDirection: 'row', justifyContent: 'space-evenly' }}>
        {group ? <Action tone="violet" label="Stage" onPress={() => setSheet('stage')} testID="console-stage"><Icon.Mic size={24} color={color.porcelain} /></Action> : null}
        <Action tone="blue" label="Prompt" onPress={() => { setPromptError(null); setSheet('prompt'); }} testID="console-prompt"><Icon.Chat size={24} color={color.porcelain} /></Action>
        <Action tone="teal" label="Vote" onPress={() => { setPromptError(null); setSheet('vote'); }} testID="console-vote"><Icon.Chart size={24} color={color.porcelain} /></Action>
        <Action label="Cuts" onPress={() => setSheet('cuts')} testID="cuts"><Icon.Camera size={24} color={color.porcelain} /></Action>
        <Action tone="violet" label="Track" onPress={() => setSheet('track')} testID="track"><Icon.Note size={24} color={color.porcelain} /></Action>
        <Action label="Fix" emphasis onPress={() => router.push(`/artist/fix/${id}`)}><Icon.Wrench size={24} color={color.orange} /></Action>
      </View>

      {/* Go live, or end the show */}
      <View style={{ position: 'absolute', left: space.l, right: space.l, bottom: 32 }}>
        {live ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Press and hold to end show"
            onPressIn={holdStart}
            onPressOut={holdEnd}
            testID="end-show"
            style={{ height: 56, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...glow('red', { radius: 14, strong: true }) }}
          >
            {/* The hold, drawn as it fills. The board implies the gesture in
                the copy and draws no progress; without one, a hold that is
                nearly done looks the same as one that has not started. */}
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${holdPct}%`, backgroundColor: 'rgba(231,29,54,0.75)' }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Icon.Stop size={20} color={color.white} />
              <Text style={{ fontFamily: face.bold, fontSize: 19, fontWeight: '700', color: color.white }}>
                {busy === 'end' ? 'Ending the show' : 'Press and hold to end show'}
              </Text>
            </View>
          </Pressable>
        ) : (
          <Button kind="main" busy={busy === 'live'} onPress={goLive} testID="go-live">Go live</Button>
        )}
      </View>

      {/* Covers the actions and the Go live button rather than printing
          over them, and blocks the taps aimed at them while it is up.
          240 reaches from the bottom of the screen to just under the
          comments, which is everything this message sits on top of. */}
      {sentNote ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 96, alignItems: 'center' }}>
          <View style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: color.teal }}>
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 15, color: color.ink }} accessibilityLiveRegion="polite" testID="console-sent-note">{sentNote}</Text>
          </View>
        </View>
      ) : null}
      <LiveNotice message={err} onDismiss={() => setErr(null)} cover={240} testID="console-notice" />

        </View>
      </ScrollView>

      {/* ── Who cuts this performance (20 Dec) ───────────────────────── */}
      {/* The host's stage in a group show: Talk, who performs, and the sound switch. */}
      {sheet === 'stage' ? (
        <Sheet dark label="Stage" onDismiss={() => setSheet(null)}>
          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: space.m, paddingBottom: space.l }}>
            <Text style={textOnDark.sectionHeading}>Stage</Text>
            {stageNotice ? <Text style={[textOnDark.body, { color: color.orange }]} accessibilityRole="alert">{stageNotice}</Text> : null}
            <GroupStagePanel stage={groupStage.stage} inRoom={groupInRoom} live={live} busy={groupStage.busy} onPerform={groupStage.perform} onTalk={groupStage.talk} onSound={groupStage.setSound} say={setStageNotice} />
          </ScrollView>
        </Sheet>
      ) : null}
      {sheet === 'perform' ? (
        <Sheet dark label="Perform" onDismiss={() => setSheet(null)}>
          <View style={{ gap: 4 }}>
            <Text style={[textOnDark.sectionHeading]}>Who cuts this performance?</Text>
            <Text style={textOnDark.supporting}>Tap one and the performance starts. Tap End performance when the song is over.</Text>
          </View>
          <PerformChoices
            cueBlocked={cueChoiceBlocked({ cues: sheetCues.length, trackLoaded: Boolean(trackHash) })}
            onStart={(direction) => { clearRefused(); change({ perform: 'start', direction }); setSheet(null); Haptics.selectionAsync().catch(() => {}); }}
          />
          <Button kind="quietDark" size="medium" onPress={() => setSheet(null)} testID="perform-cancel">Not yet</Button>
        </Sheet>
      ) : null}

      {/* ── The Cuts sheet ───────────────────────────────────────────── */}
      {sheet === 'cuts' ? (
        <Sheet dark label="Cuts" onDismiss={() => setSheet(null)}>
          <View style={{ gap: 4 }}>
            <Text style={[textOnDark.sectionHeading]}>Cuts</Text>
            <Text style={textOnDark.supporting}>
              {versus ? (mode === 'auto' ? 'The director is cutting. Take one yourself and it hands over to you.' : 'You are cutting. Director: Auto hands it back.') : performLine(program, { cameras: Object.values(cameras).filter((c) => c?.live).length })}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: space.s }}>
            {rows.map((c) => {
              const on = cut === c.role;
              return (
                <Pressable
                  key={c.role}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: !c.available }}
                  accessibilityLabel={`${c.label}${c.available ? '' : `, unavailable. ${c.why}`}`}
                  testID={`cut-${c.role}`}
                  onPress={() => takeCut(c.role)}
                  style={{
                    flex: 1, height: 96, borderRadius: radius.field, overflow: 'hidden',
                    alignItems: 'center', justifyContent: 'center',
                    borderWidth: on ? 3 : 2,
                    borderStyle: c.available ? 'solid' : 'dashed',
                    borderColor: on ? color.teal : 'rgba(253,255,252,0.3)',
                    backgroundColor: gradient.base.mediaTile,
                    opacity: c.available ? 1 : 0.55,
                  }}
                >
                  <Text style={{ fontFamily: on ? face.bold : face.regular, fontSize: 15, fontWeight: on ? '700' : '400', color: color.porcelain }}>{c.label}</Text>
                  {on ? <Text style={{ fontFamily: face.bold, fontSize: 11, letterSpacing: 1, color: color.teal, marginTop: 2 }}>ON AIR</Text> : null}
                </Pressable>
              );
            })}
          </View>

          {rows.filter((c) => !c.available).map((c) => (
            <Text key={c.role} style={textOnDark.supporting}>{c.label}: {c.why}</Text>
          ))}

          <View style={{ flexDirection: 'row', gap: space.s }}>
            <Button kind="quietDark" size="medium" style={{ flex: 1 }} onPress={() => { takeCut('auto'); setSheet(null); }}>Back to Auto</Button>
            <Button kind="main" size="medium" style={{ flex: 1 }} onPress={() => setSheet('look')}>Change the look</Button>
          </View>
        </Sheet>
      ) : null}

      {/* ── The backing track ────────────────────────────────────────── */}
      {sheet === 'track' ? (
        <Sheet dark label="Backing track" onDismiss={() => setSheet(null)}>
          <Text style={textOnDark.sectionHeading}>Backing track</Text>

          {/* The transport line, the bar and the clock are the shared
              readout: the same four states in the same words as the
              website, and the only part of this screen that redraws as
              the playhead moves (src/TrackReadout.js). The console is
              the screen an artist is live on, so it must not redraw
              itself four times a second for the length of a song. */}
          <TrackReadout dark cueHint titleStyle={textOnDark.rowTitle} testID="track-transport" />
          {backing.transport.state === 'empty' ? (
            <Text style={textOnDark.rowTitle} testID="track-transport-line">{describeTransport(backing.transport)}</Text>
          ) : null}

          {backing.error ? (
            <Text style={textOnDark.supporting} testID="track-error">{backing.error}</Text>
          ) : null}

          {backing.transport.state === 'empty' ? (
            <Text style={textOnDark.supporting}>
              Load a track from your studio first. Headphones have to be in: through
              the speaker your microphone hears the track too, and it goes out twice.
            </Text>
          ) : (
            <>
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                <Button
                  kind="quietDark"
                  size="medium"
                  style={{ flex: 1 }}
                  onPress={backing.togglePlay}
                  testID="track-play"
                >
                  {backing.transport.state === 'playing' ? 'Pause' : 'Play'}
                </Button>
                <Button
                  kind="quietDark"
                  size="medium"
                  style={{ flex: 1 }}
                  onPress={() => backing.seek(0)}
                  testID="track-restart"
                >
                  Back to start
                </Button>
              </View>

            </>
          )}

          <Button kind="quietDark" size="medium" onPress={() => setSheet(null)}>Done</Button>
        </Sheet>
      ) : null}

      {/* ── The look ─────────────────────────────────────────────────── */}
      {sheet === 'look' ? (
        <Sheet dark label="Look" onDismiss={() => setSheet(null)}>
          <Text style={textOnDark.sectionHeading}>Look</Text>
          {/* Which camera the look is for. Every camera, or one. */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
            {['all', ...LOOK_CAMERAS].map((c) => {
              const on = lookCamera === c;
              const here = c === 'all' || Boolean(cameras[c]);
              return (
                <FloatPressable
                  key={c}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, disabled: !here }}
                  accessibilityLabel={`${c === 'all' ? 'Every camera' : CUTS.find((x) => x.role === c)?.label || c}${on ? ', chosen' : ''}${here ? '' : ', not connected'}`}
                  disabled={!here}
                  onPress={() => setLookCamera(c)}
                  testID={`look-camera-${c}`}
                  style={{ minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', opacity: here ? 1 : 0.45, ...glow(on ? 'teal' : 'porcelain', { radius: 12, strong: on }) }}
                >
                  <Text style={{ fontFamily: on ? face.bold : face.regular, fontWeight: on ? '700' : '400', fontSize: 15, color: color.porcelain }}>
                    {c === 'all' ? 'Every camera' : CUTS.find((x) => x.role === c)?.label || c}
                  </Text>
                </FloatPressable>
              );
            })}
          </View>
          <ScrollView style={{ maxHeight: 280 }}>
            {LOOK_CHOICES.map((l) => (
              <Pressable
                key={l.key}
                accessibilityRole="radio"
                accessibilityState={{ selected: lookKey === l.key }}
                accessibilityLabel={`${l.label}${lookKey === l.key ? ', chosen' : ''}. ${l.note}`}
                onPress={() => setLook({ lut: l.key, strength: 1 })}
                testID={`look-${l.key}`}
                style={{ paddingVertical: space.m, flexDirection: 'row', alignItems: 'center', gap: space.m }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[textOnDark.rowTitle]}>{l.label}</Text>
                  <Text style={textOnDark.supporting}>{l.note}</Text>
                </View>
                {lookKey === l.key ? <Icon.Check size={22} color={color.teal} /> : null}
              </Pressable>
            ))}
          </ScrollView>
          <Button kind="quietDark" size="medium" busy={busy === 'look'} onPress={() => setSheet(null)}>Done</Button>
        </Sheet>
      ) : null}

      {/* ── A prompt for viewers ─────────────────────────────────────── */}
      {sheet === 'prompt' ? (
        <Sheet label="Ask viewers something" onDismiss={() => setSheet(null)}>
          <Text style={text.sectionHeading}>Ask viewers something</Text>
          <Field
            label="Your question"
            value={promptText}
            onChangeText={setPromptText}
            placeholder="What should I play next?"
            testID="prompt-text"
          />
          {promptError ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.red }} accessibilityRole="alert" testID="prompt-error">{promptError}</Text> : null}
          <Button kind="main" busy={promptBusy} disabled={!promptText.trim()} onPress={() => pushPrompt(false)} testID="prompt-send">Send it to the show</Button>
        </Sheet>
      ) : null}

      {/* ── A vote: a question and the answers to pick from ──────────── */}
      {sheet === 'vote' ? (
        <Sheet label="Put it to a vote" onDismiss={() => setSheet(null)}>
          <Text style={text.sectionHeading}>Put it to a vote</Text>
          <Field label="Your question" value={promptText} onChangeText={setPromptText} placeholder="Which song next?" testID="vote-text" />
          {voteOptions.map((o, i) => (
            <Field
              key={i}
              label={`Answer ${i + 1}`}
              value={o}
              onChangeText={(v) => setVoteOptions((all) => all.map((x, j) => (j === i ? v : x)))}
              testID={`vote-option-${i}`}
            />
          ))}
          {voteOptions.length < 4 ? (
            <Button kind="quiet" size="medium" onPress={() => setVoteOptions((all) => [...all, ''])} testID="vote-add-option">Add another answer</Button>
          ) : null}
          {promptError ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.red }} accessibilityRole="alert" testID="vote-error">{promptError}</Text> : null}
          <Button kind="main" busy={promptBusy} disabled={!promptText.trim()} onPress={() => pushPrompt(true)} testID="vote-send">Send the vote to the show</Button>
        </Sheet>
      ) : null}
    </Screen>
  );
}

/** The cameras sending in a room, by artist and by the camera they are: { a: { main: true, close: true } }. */
const NO_ROLES = Object.freeze({});
function rolesInRoom(room) {
  const out = {};
  for (const c of camerasInRoom(room)) {
    if (!c.role) continue;
    const slot = c.slot || 'a';
    (out[slot] = out[slot] || {})[c.role] = true;
  }
  return out;
}

/** One of the actions along the bottom, each in its own colour of light. */
function Action({ label, onPress, children, tone = 'porcelain', emphasis = false, testID }) {
  return (
    <FloatPressable accessibilityRole="button" accessibilityLabel={label} testID={testID} onPress={onPress} style={{ width: 62, alignItems: 'center', gap: 6 }}>
      <View style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center', ...glow(emphasis ? 'orange' : tone, { radius: 16, strong: emphasis }) }}>
        {children}
      </View>
      <Text style={[{ fontFamily: emphasis ? face.bold : face.regular, fontSize: 14, fontWeight: emphasis ? '700' : '400', color: color.porcelain }, overPicture]}>{label}</Text>
    </FloatPressable>
  );
}
