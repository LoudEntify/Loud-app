// One camera's picture.
//
// The app's own video view where the app has it (LoudVideoView, in
// native/modules/loud-camera): a view that stacks, fades and moves like
// any other and can draw a look. Where it does not (an iPhone build, an
// app installed before 2 December, Expo Go) or where it has failed on
// this phone, LiveKit's view, which shows the picture and cannot do
// those things.
//
// ── IT FALLS BACK BY ITSELF ───────────────────────────────────
// The app's view was written without a phone to run it on. So it is on
// trial every time it is used: if it reports a failure, or has not drawn
// a frame within FIRST_FRAME_TRIAL_MS of being given a camera while
// LiveKit says that camera is sending, this camera is handed to
// LiveKit's view for the rest of the sitting and the reason is reported
// (src/report.js). After two cameras have had to do that, every camera
// uses LiveKit's view until the app is restarted. A show is never left
// without a picture for the sake of a nicer cut.
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { requireOptionalNativeModule, requireNativeViewManager } from 'expo-modules-core';
import { nativeLook } from '@loud/lib/pipeline/lutNative.js';
import { report } from '../report';

let StockVideoTrack = null;
try { StockVideoTrack = require('@livekit/react-native').VideoTrack; } catch { /* Expo Go: no native LiveKit */ }

let NativeView = null;
try { if (requireOptionalNativeModule('LoudVideoView')) NativeView = requireNativeViewManager('LoudVideoView'); } catch { NativeView = null; }

export const FIRST_FRAME_TRIAL_MS = 5000;
let failures = 0;

/** True while this app can stack, fade and grade its camera views. */
export const ownViewWorks = () => Boolean(NativeView) && failures < 2;

/** What the app's view needs to find a LiveKit track: its peer connection and its id. */
function trackKey(publication) {
  const mst = publication?.track?.mediaStreamTrack;
  if (!mst || typeof mst.id !== 'string') return null;
  const pc = mst.remote ? Number(mst._peerConnectionId) : -1;
  return Number.isFinite(pc) ? { pc, id: mst.id } : null;
}

/**
 * @param camera    { identity, participant, publication }
 * @param fit       'cover' | 'contain'
 * @param look      { lut, strength } or null. Drawn only by the app's own view.
 * @param mirror    true for a front camera shown to its own artist
 * @param onReady   () => void, once this camera has a frame on screen
 * @param stockZ    for LiveKit's view only: 1 puts it over another of them
 */
export function CameraView({ camera, style, fit = 'cover', look = null, mirror = false, onReady = null, stockZ = 0 }) {
  const key = useMemo(() => trackKey(camera?.publication), [camera?.publication, camera?.publication?.track]);
  const [stock, setStock] = useState(false);
  const drew = useRef(false);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const own = Boolean(NativeView) && failures < 2 && !stock && Boolean(key);
  const id = camera?.identity || '';

  // The trial.
  useEffect(() => {
    if (!own) return undefined;
    drew.current = false;
    const t = setTimeout(() => {
      if (drew.current) return;
      const pub = camera?.publication;
      // No frame, and it is not because the camera is not sending.
      if (!pub?.track || pub.isMuted) return;
      failures += 1;
      report('video_view_fallback', { why: 'no first frame', camera: id.slice(0, 40), failures });
      setStock(true);
    }, FIRST_FRAME_TRIAL_MS);
    return () => clearTimeout(t);
  }, [own, key?.id, key?.pc, id, camera?.publication]);

  // LiveKit's view cannot say when it has drawn. A camera shown with it
  // is taken as ready a moment after it is put on screen.
  useEffect(() => {
    if (own || !camera?.publication?.track) return undefined;
    const t = setTimeout(() => readyRef.current?.(), 350);
    return () => clearTimeout(t);
  }, [own, camera?.publication?.track]);

  const packed = useMemo(() => (own ? nativeLook(look) : null), [own, look?.lut, look?.strength]);

  if (own) {
    return (
      <NativeView
        style={style}
        track={key}
        fit={fit}
        mirror={mirror}
        look={packed ? { table: packed.table, size: packed.size, strength: packed.strength } : null}
        onFirstFrame={() => { drew.current = true; readyRef.current?.(); }}
        onFailure={(e) => {
          const what = e?.nativeEvent?.what || 'view';
          report('video_view_failure', { what, why: String(e?.nativeEvent?.reason || ''), camera: id.slice(0, 40) });
          // A look that would not draw leaves the picture as it was: no
          // need to change views. Anything else, and LiveKit's takes over.
          if (what !== 'look') { failures += 1; setStock(true); }
        }}
        testID={`camera-${id}`}
      />
    );
  }
  if (StockVideoTrack && camera?.publication?.track && camera?.participant) {
    return (
      <View style={[{ overflow: 'hidden' }, style]} testID={`camera-${id}`}>
        <StockVideoTrack
          trackRef={{ participant: camera.participant, publication: camera.publication, source: 'camera' }}
          style={{ flex: 1 }}
          objectFit={fit}
          mirror={mirror}
          zOrder={stockZ}
        />
      </View>
    );
  }
  return <View style={style} />;
}
