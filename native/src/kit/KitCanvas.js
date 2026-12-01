// The picture kit check is drawn over: a camera, filling the screen.
//
// Korey, 1 Dec: "all this should appear on the video canvas. We can
// make the video canvas a bit blurry so text and buttons show well
// except of course when we are doing the camera/video settings where
// we need to see the effect of our setting clearly."
//
// ── WHICH PICTURE ─────────────────────────────────────────────
// This device's own camera, as it is being SENT, or a paired camera
// the artist tapped on the cameras step.
//
// "As it is being sent" is the change from the list this replaces.
// That screen drew this phone through Expo's CameraView while the
// rehearsal room published the same phone through the capturer: two
// owners of one camera, which docs/DECISIONS.md (26 Oct) rules out, and
// a preview that could not show a zoom, a flip or a turn because none
// of them were happening to it. Now the picture on screen is the
// capturer's own publication, so what the artist frames here is what
// goes out. CameraView is only the fallback, for a build without the
// capturer or a rehearsal room that would not open, and it is never up
// while the capturer is starting or running.
//
// ── SHARP OR DIMMED ───────────────────────────────────────────
// Sharp on the camera steps. Elsewhere the picture is softened and
// darkened so words read over it. On an iPhone that is a real blur. On
// Android the system cannot blur live video behind a view, so there it
// is a dark wash without the blur: the words read the same, the
// picture behind is simply dimmer rather than soft.
import { View } from 'react-native';
import { CameraView } from 'expo-camera';
import { BlurView } from 'expo-blur';
import { MediaTile } from '../ui';
import { REHEARSAL_FAILED } from '../rehearsalRoom';
import { available as capturerAvailable } from '../../modules/loud-camera';

let VideoTrack = null;
try { VideoTrack = require('@livekit/react-native').VideoTrack; } catch { /* Expo Go: no native LiveKit */ }
let RTCView = null;
try { RTCView = require('@livekit/react-native-webrtc').RTCView; } catch { /* Expo Go: no native WebRTC */ }

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };

/**
 * What the canvas can draw for this device right now:
 *   'live'      the capturer's own publication, from the rehearsal room
 *   'starting'  the room is opening or about to; nothing else may hold
 *               the camera meanwhile
 *   'preview'   the fallback viewfinder: this build has no capturer, or
 *               the rehearsal room would not open
 *   'blocked'   camera permission has not been given
 *
 * `capturer` is whether this build carries the camera module at all.
 */
export function ownPictureKind({ rehearsal, permitted, capturer = true }) {
  if (!permitted) return 'blocked';
  // The camera has a picture. It does not have to be in the room yet.
  if (rehearsal?.preview?.mediaStream) return 'live';
  if (!capturer || rehearsal?.phase === REHEARSAL_FAILED) return 'preview';
  return 'starting';
}

/**
 * This device's own picture, drawn straight from its camera track.
 *
 * It is the same call LiveKit's own VideoTrack makes (an RTCView on the
 * track's media stream), without waiting for the track to be published:
 * the artist sees themselves as soon as the camera opens. `overlay` for
 * a small picture drawn over the big one.
 */
export function OwnFeed({ track, style, overlay = false, mirror = false, waiting = 'Starting your camera' }) {
  let url = null;
  try { url = track?.mediaStream?.toURL?.() || null; } catch { url = null; }
  if (RTCView && url) {
    return <RTCView streamURL={url} style={[{ flex: 1 }, style]} objectFit="cover" mirror={mirror} zOrder={overlay ? 1 : 0} />;
  }
  return <MediaTile label={waiting} style={[{ flex: 1 }, style]} />;
}

/** One camera from the room, or a tile that says it is waiting. `overlay` for a small picture drawn over the big one. */
export function RoomFeed({ camera, style, overlay = false, mirror = false, waiting = 'Waiting for this camera' }) {
  if (VideoTrack && camera?.publication?.track && camera?.participant) {
    return (
      <VideoTrack
        trackRef={{ participant: camera.participant, publication: camera.publication, source: 'camera' }}
        style={[{ flex: 1 }, style]}
        objectFit="cover"
        mirror={mirror}
        // Android draws video on its own surface. A small picture over
        // the full-screen one has to be told it sits on top, or it is
        // drawn underneath and never seen.
        zOrder={overlay ? 1 : 0}
      />
    );
  }
  return <MediaTile label={waiting} style={[{ flex: 1 }, style]} />;
}

/**
 * @param rehearsal  what useRehearsalRoom() returned
 * @param permitted  camera permission granted
 * @param remote     a paired camera to show instead of this device, or null
 * @param facing     this device's lens, for the mirror and the fallback
 * @param sharp      true on the camera steps
 */
export function KitCanvas({ rehearsal, permitted, remote = null, facing = 'back', sharp = false }) {
  const kind = ownPictureKind({ rehearsal, permitted, capturer: capturerAvailable });

  let picture;
  if (remote) {
    picture = <RoomFeed camera={remote} />;
  } else if (kind === 'live') {
    // A person expects to see themselves as in a mirror
    // (lib/camera/facing.js mirrorRule). This is the self-view only;
    // which way round viewers get it is the Flip button's business.
    picture = <OwnFeed track={rehearsal.preview} mirror={facing === 'front'} />;
  } else if (kind === 'starting') {
    picture = <MediaTile label="Starting your camera" style={{ flex: 1 }} />;
  } else if (kind === 'preview') {
    picture = <CameraView style={{ flex: 1 }} facing={facing} accessibilityLabel="Your own camera, as a rehearsal" />;
  } else {
    picture = <MediaTile label="Allow camera access to see your picture" style={{ flex: 1 }} />;
  }

  return (
    <View style={FILL} testID="kit-canvas" accessibilityLabel={remote ? 'A camera in your rig' : 'Your own camera'}>
      {picture}
      {sharp ? null : (
        <>
          <BlurView pointerEvents="none" intensity={36} tint="dark" style={FILL} />
          <View pointerEvents="none" style={[FILL, { backgroundColor: 'rgba(1,22,39,0.5)' }]} testID="kit-canvas-dim" />
        </>
      )}
    </View>
  );
}
