// Watching a show in its own room, on the phone.
//
// The app's side of lib/delivery.js. Korey, 1 Dec: "let viewers watch
// live through Loudentify" and "viewers do not lose artist audio or
// video at any time. Except if the artist closes the show."
//
// ── WHAT A VIEWER RECEIVES ────────────────────────────────────
// Korey, 2 Dec: "the viewer should only receive the final product, not
// all 3 cameras at once. Viewer is viewing final product, so cuts should
// happen elsewhere while viewer receives final product."
// So the phone plays one stream: the show as cut, graded and mixed
// upstream, from the show's audience room. If that stream is not there
// it plays the one camera on air from the show's own room, so the show
// is still watched. What is received is decided in
// lib/player/feedRules.js and done by lib/player/feedSession.js, both
// shared with the website. This is the phone part: the picture drawn to
// fill the space it is given, the phone told it is playing music, and a
// line of words in place of the picture whenever there is not one.
//
// It never shows the viewer a button to press to get the show back.
// It keeps trying for as long as this screen is open, tries at once
// when the app comes back to the front, and says what it is doing.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useReducer, useRef, useState } from 'react';
import { View, AppState } from 'react-native';
import { Text } from '../ui/Text';
import { Room, RoomEvent } from 'livekit-client';
import { color, face } from '../ui';
import { api } from '../api';
import { livePositionMs, viewerIdentity, createLiveLink } from '@loud/lib/player/liveRoomRules.js';
import { createFeedSession } from '@loud/lib/player/feedSession.js';
import { ProgramStage } from './ProgramStage';
import { report } from '../report';

let AudioSession = null;
let AndroidAudioTypePresets = null;
try { ({ AudioSession, AndroidAudioTypePresets } = require('@livekit/react-native')); } catch { /* Expo Go: no native LiveKit */ }

// ── A VIEWER IS LISTENING TO MUSIC, NOT ON A CALL ─────────────
// LiveKit sets a phone up for a two-way call unless told otherwise:
// Android's call mode, the call volume, a loudspeaker tuned for speech.
// A viewer sends nothing and is listening to a show, so the phone is
// told this is media: the ordinary speaker or earphones, the media
// volume the side buttons change, and no speech tuning on the music.
// It is LiveKit's own preset for this ("media playback"). It has to be
// set before joining, and it is put back to the call preset on leaving
// so nothing that opens a room afterwards inherits it.
async function soundForWatching() {
  try { if (AndroidAudioTypePresets?.media) await AudioSession?.configureAudio?.({ android: { audioTypeOptions: AndroidAudioTypePresets.media } }); } catch { /* the default still plays */ }
  try { await AudioSession?.startAudioSession?.(); } catch { /* sound still plays on Android */ }
}
async function soundPutBack() {
  try { await AudioSession?.stopAudioSession?.(); } catch { /* closing */ }
  try { if (AndroidAudioTypePresets?.communication) await AudioSession?.configureAudio?.({ android: { audioTypeOptions: AndroidAudioTypePresets.communication } }); } catch { /* closing */ }
}

const LINES = {
  connecting: 'Connecting to the show',
  reconnecting: 'Reconnecting',
  waiting: 'Waiting for the artist’s picture',
};

export const LiveRoomSource = forwardRef(function LiveRoomSource({ show, width, height, onState, fit = 'cover', onPicture = null }, ref) {
  const [status, setStatus] = useState('connecting');
  const [, bump] = useReducer((n) => n + 1, 0);
  const session = useRef(null);     // the feed being watched (lib/player/feedSession.js)
  const onScreen = useRef([]);      // whose pictures the stage is showing now
  const hadPicture = useRef(false);
  const showRef = useRef(show);
  showRef.current = show;

  useImperativeHandle(ref, () => ({
    kind: 'loudentify-live',
    async positionMs() { return livePositionMs(showRef.current); },
  }), []);

  const showId = show?.id;
  useEffect(() => {
    if (!showId) return undefined;
    let alive = true;

    const name = viewerIdentity(showRef.current?.id);
    /** Where to watch, asked of the server: the final product if it is there, the cameras if not. */
    const ask = async ({ want = null, check = false } = {}) => {
      const q = [`identity=${encodeURIComponent(name)}`, want ? `want=${encodeURIComponent(want)}` : '', check ? 'check=1' : ''].filter(Boolean).join('&');
      const got = await api(`/api/viewer/show/${encodeURIComponent(showId)}/feed?${q}`);
      if (!got.ok || !got.data?.mode) throw new Error(got.data?.error || 'could not get in');
      return got.data;
    };

    const connectOnce = async () => {
      const mine = createFeedSession({
        show: () => showRef.current,
        ask,
        livekit: { Room, RoomEvent },
        // Nothing is kept arriving that is not on screen. What is on
        // screen is kept until the stage has gone to the next picture.
        held: () => onScreen.current,
        onChange: () => { if (alive && session.current === mine) bump(); },
        onMove: (what) => {
          if (!alive || session.current !== mine) return;
          // LiveKit puts a short drop right by itself. Say so while it does.
          if (what === 'reconnecting') setStatus('reconnecting');
          else {
            setStatus('live'); bump();
            if (what === 'program' || what === 'direct') report('feed_moved', { to: what }, showRef.current?.id);
          }
        },
        // The phone has to be told it is playing sound, and what kind.
        beforeJoin: soundForWatching,
      });
      await mine.open();
      session.current = mine;
      onScreen.current = [];
      report('feed_joined', { mode: mine.view().mode }, showRef.current?.id);
      return {
        onClosed(fn) { mine.onClosed((reason) => { if (session.current === mine) session.current = null; fn(reason); }); },
        async close() { if (session.current === mine) session.current = null; await mine.close(); },
      };
    };

    const link = createLiveLink({
      connect: connectOnce,
      onState: (state) => {
        if (!alive) return;
        if (state === 'live') { setStatus('live'); onState?.('playing'); bump(); }
        if (state === 'connecting') { setStatus('connecting'); onState?.('loading'); }
        if (state === 'reconnecting') { setStatus('reconnecting'); onState?.('buffering'); }
      },
    });
    link.start();
    // Back in front: try now rather than wait out the timer.
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') link.retryNow(); });

    return () => {
      alive = false;
      sub.remove();
      link.stop();
      soundPutBack();
    };
  }, [showId, onState]);

  // Kept on screen through a short drop: the last picture with
  // "Reconnecting" over it says more than a dark space does.
  const view = session.current?.view() || null;
  if (view?.picture) hadPicture.current = true;
  // The final product was on screen and has stopped arriving: the phone
  // is already getting the show back another way, so it says so. Before
  // any picture, or in the cameras' room with nobody there, it is waiting.
  const gap = view?.mode === 'program' && hadPicture.current ? LINES.reconnecting : LINES.waiting;
  const line = status !== 'live' ? LINES[status] : view?.picture ? null : gap;

  // Whether there is a picture to look at. A screen with something
  // better to show than a dark space while there is not (the show's
  // cover on Discover) is told.
  const hasPicture = status === 'live' && Boolean(view?.picture);
  useEffect(() => { onPicture?.(hasPicture); }, [hasPicture, onPicture]);

  // The stage has gone to another picture: the one it left can be let go.
  const shownChanged = useCallback((identities) => {
    onScreen.current = identities;
    session.current?.stageChanged();
  }, []);

  return (
    <View style={{ width, height, backgroundColor: color.inkDeep, overflow: 'hidden' }} testID="live-room">
      {/* One picture: the final product, or the camera on air when
          that is not there. The stage holds what it is showing until
          the next has a frame (./ProgramStage.js). */}
      {view ? (
        <ProgramStage
          cameras={view.feeds}
          layers={view.layers}
          transition={view.transition}
          lookOf={view.lookOf}
          onShown={shownChanged}
          width={width}
          height={height}
          fit={fit}
          showId={show?.id || null}
        />
      ) : null}
      {line ? (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: view?.picture ? 'rgba(1,22,39,0.72)' : 'transparent' }}>
          <Text style={{ fontFamily: face.regular, fontSize: 16, color: color.porcelain, textAlign: 'center' }} accessibilityLiveRegion="polite" testID="live-room-line">{line}</Text>
        </View>
      ) : null}
    </View>
  );
});
