// Watching a show in its own room, on the phone.
//
// The app's side of lib/delivery.js. Korey, 1 Dec: "let viewers watch
// live through Loudentify" and "viewers do not lose artist audio or
// video at any time. Except if the artist closes the show."
//
// The rules (which camera is on air, whose sound, when to reconnect)
// are lib/player/liveRoomRules.js, shared with the website. This is the
// phone part: one LiveKit room, joined to watch and never to send, the
// on-air camera drawn to fill the space it is given, and a line of
// words in place of the picture whenever there is not one.
//
// It never shows the viewer a button to press to get the show back.
// It keeps trying for as long as this screen is open, tries at once
// when the app comes back to the front, and says what it is doing.
import { forwardRef, useEffect, useImperativeHandle, useReducer, useRef, useState } from 'react';
import { View, Text, AppState } from 'react-native';
import { Room, RoomEvent } from 'livekit-client';
import { color, face } from '../ui';
import { api } from '../api';
import {
  parseRoomState, stageFor, isPerformerIdentity, livePositionMs, viewerIdentity, createLiveLink,
} from '@loud/lib/player/liveRoomRules.js';

let VideoTrack = null;
let AudioSession = null;
let AndroidAudioTypePresets = null;
try { ({ VideoTrack, AudioSession, AndroidAudioTypePresets } = require('@livekit/react-native')); } catch { /* Expo Go: no native LiveKit */ }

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

/** Every camera in the room that is sending, as { identity, participant, publication }. */
function camerasIn(room) {
  const out = [];
  room?.remoteParticipants?.forEach?.((p) => p.videoTrackPublications?.forEach?.((pub) => {
    if (pub.track && !pub.isMuted) out.push({ identity: p.identity, participant: p, publication: pub });
  }));
  return out;
}

export const LiveRoomSource = forwardRef(function LiveRoomSource({ show, width, height, onState, fit = 'cover', onPicture = null }, ref) {
  const [status, setStatus] = useState('connecting');
  const [, bump] = useReducer((n) => n + 1, 0);
  const room = useRef(null);
  const showRef = useRef(show);
  showRef.current = show;

  useImperativeHandle(ref, () => ({
    kind: 'loudentify-live',
    async positionMs() { return livePositionMs(showRef.current); },
  }), []);

  const roomName = show?.room_name;
  useEffect(() => {
    if (!roomName) return undefined;
    let alive = true;

    // Viewers take the pictures and the artists' sound, and nothing
    // from a camera on a stand (it sends no sound anyway).
    const take = (pub, participant) => {
      const kind = String(pub?.kind ?? '');
      const want = kind === 'video' || (kind === 'audio' && isPerformerIdentity(participant?.identity));
      try { pub?.setSubscribed?.(want); } catch { /* a track that has gone */ }
    };

    const connectOnce = async () => {
      const got = await api(`/api/token?room=${encodeURIComponent(roomName)}&identity=${encodeURIComponent(viewerIdentity(showRef.current?.id))}`);
      if (!got.ok || !got.data?.token) throw new Error(got.data?.error || 'could not get in');
      // The phone has to be told it is playing sound, and what kind.
      await soundForWatching();

      const r = new Room({ adaptiveStream: false });
      const redraw = () => { if (alive) bump(); };
      for (const e of [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.RoomMetadataChanged]) r.on(e, redraw);
      r.on(RoomEvent.TrackPublished, take);
      // LiveKit puts a short drop right by itself. Say so while it does.
      r.on(RoomEvent.Reconnecting, () => { if (alive) setStatus('reconnecting'); });
      r.on(RoomEvent.Reconnected, () => { if (alive) { setStatus('live'); bump(); } });

      await r.connect(got.data.url, got.data.token, { autoSubscribe: false });
      r.remoteParticipants?.forEach?.((p) => p.trackPublications?.forEach?.((pub) => take(pub, p)));
      room.current = r;
      return {
        onClosed(fn) { r.on(RoomEvent.Disconnected, (reason) => { if (room.current === r) room.current = null; fn(reason); }); },
        async close() { if (room.current === r) room.current = null; await r.disconnect(); },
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
  }, [roomName, onState]);

  const r = room.current;
  const noted = parseRoomState(r?.metadata);
  const stage = status === 'live' && r ? stageFor({
    cameras: camerasIn(r),
    mode: show?.performance_mode === 'versus' ? 'versus' : 'solo',
    view: noted.versusView || show?.versus_view || 'conversation',
    cut: noted.cut,
    slot: show?.active_performer_slot || 'a',
    orientation: show?.orientation,
  }) : [];
  const line = status !== 'live' ? LINES[status] : stage.length ? null : LINES.waiting;

  // Whether there is a picture to look at. A screen with something
  // better to show than a dark space while there is not (the show's
  // cover on Discover) is told.
  const hasPicture = stage.length > 0;
  useEffect(() => { onPicture?.(hasPicture); }, [hasPicture, onPicture]);

  return (
    <View style={{ width, height, backgroundColor: color.inkDeep, overflow: 'hidden' }} testID="live-room">
      {VideoTrack ? stage.map((layer) => (
        <View
          key={`${layer.slot}-${layer.role}`}
          style={{
            position: 'absolute', overflow: 'hidden',
            left: layer.rect.x * width, top: layer.rect.y * height, width: layer.rect.w * width, height: layer.rect.h * height,
            borderRadius: layer.role === 'corner' ? 10 : 0,
          }}
        >
          <VideoTrack
            trackRef={{ participant: layer.camera.participant, publication: layer.camera.publication, source: 'camera' }}
            style={{ flex: 1 }}
            // 'cover' fills the space and crops; 'contain' shows all of the
            // picture with bars. A landscape show on an upright phone is
            // shown whole: filling would cut away most of it.
            objectFit={layer.role === 'corner' ? 'cover' : fit}
            // Android draws video on its own surface: the small picture
            // has to be told it sits on top of the big one.
            zOrder={layer.role === 'corner' ? 1 : 0}
          />
        </View>
      )) : null}
      {line ? (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <Text style={{ fontFamily: face.regular, fontSize: 16, color: color.porcelain, textAlign: 'center' }} accessibilityLiveRegion="polite" testID="live-room-line">{line}</Text>
        </View>
      ) : null}
    </View>
  );
});
