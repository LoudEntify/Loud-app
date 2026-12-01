// native/modules/loud-camera/index.js — JS surface of the spike's native
// camera. `available` is false in Expo Go and in any build without the
// module, and every call then rejects with a plain message, so the rest
// of the app (which never imports this) is untouched.
import { requireNativeModule } from 'expo-modules-core';

let native = null;
try { native = requireNativeModule('LoudCamera'); } catch { native = null; }

export const available = Boolean(native);

/**
 * Does this build's native module have this function?
 *
 * `native ?` was the only guard for a long time, and it is not enough:
 * the module exists on an iPhone with a fraction of these functions, and
 * exists in an older installed build without the newer ones. Calling a
 * function that is not there throws synchronously, which a screen sees
 * as a crash rather than as "not available here".
 */
const has = (name) => Boolean(native) && typeof native[name] === 'function';
const NOT_ON_THIS_PHONE = 'this is not available in the build on this phone';

// ── Is the app on this phone as new as these screens? ──────────
//
// The screens arrive from the development server the moment they
// change. The camera and audio code underneath them only changes when
// the app itself is installed again. So the two can be out of step, and
// on 1 December they were: Korey cued a track with the new screens on
// the app from before 30 November, the new call passed two values to a
// function that still took one, and the screen showed a red error
// naming a source file.
//
// That is a thing to SAY, in words, before the artist presses anything.
// These are the functions the newest audio work added. If the phone has
// all of them, the app is current. Add to the list when native audio
// code gains a function the screens depend on.
const NEWEST_AUDIO = ['setVoiceMonitor', 'audioDiagnostics', 'sha256OfFile'];

/** True when the installed app has every audio function these screens call. */
export const audioAppIsCurrent = () => NEWEST_AUDIO.every(has);

/** What to tell the artist when it does not. One sentence, one action. */
export const OLD_APP_MESSAGE = 'This is an older version of the app, so the audio features will not work yet. Install the newest version, then try again.';
const missing = () => Promise.reject(new Error('LoudCamera native module is not in this build: use the EAS development build (docs/NEEDS_KOREY.md).'));

/** B2 capability profile, raw (normalise with src/spike/survey.js). No camera is opened. */
export function survey() { return native ? native.survey() : missing(); }

/**
 * Start capturing and return a react-native-webrtc MediaStream whose video
 * track is fed by the native capturer. The track is published with
 * livekit-client's LocalVideoTrack (src/spike/runtime.js). `frameSource`
 * 'auto' | 'hardware' | 'gpu' | 'cpu' picks the frame path (see
 * LoudCameraXCapturer.kt); the one actually chosen is in every state
 * sample and move result as `frameSource`.
 */
/**
 * Start the camera. EVERY option must be listed here: this function
 * rebuilds the object it passes to native, so an option it does not name
 * is dropped in silence. That cost an evening on 25 Oct, when the front
 * camera's flip and the frame-rate range were both sent from the runtime
 * and neither arrived. The returned `info.sent` is what native was really
 * given, so the phone's log can show it and the next one is caught at once.
 */
export async function start({ facing = 'back', width = 1080, height = 1920, fps = 30, fpsRange = null, frameSource = 'auto', mirrorOutput = false } = {}) {
  if (!native) return missing();
  const opts = { facing, width, height, fps, frameSource, mirrorOutput: Boolean(mirrorOutput) };
  if (Array.isArray(fpsRange) && fpsRange.length === 2 && fpsRange.every((v) => Number.isFinite(v))) opts.fpsRange = fpsRange;
  const info = { ...(await native.start(opts)), sent: opts };
  const { MediaStream } = require('@livekit/react-native-webrtc');
  const stream = new MediaStream({ streamId: info.streamId, streamReactTag: info.streamId, tracks: info.tracks });
  return { stream, info };
}
export function stop() { return native ? native.stop() : missing(); }

/**
 * One move for zooms and pans alike. kind 'zoom' | 'pan'; mode from
 * zoomPlan.realise (region | device | device+crop | digital); steps
 * [{atMs, deviceZoom, crop:[x,y,w,h]}] from zoomPlan.movePlan; requested
 * is what the result's `achieved` is compared with. Resolves with the
 * move result once the last step has been applied (or the move was
 * cancelled: `cancelled: true`).
 */
export function move(kind, mode, steps, requested) { return native ? native.move(kind, mode, steps, requested) : missing(); }
/**
 * Pro mode (docs/SPIKE_PRO_MODE_PLAN.md): one manual-control change.
 * control 'iso' | 'shutter' | 'wb' | 'focus' | 'ev' | 'lock' | 'unlock' |
 * 'enable' | 'disable'; value ISO, ms, Kelvin, diopters, stops, or
 * 'ae' | 'awb' | 'af' for the locks. Resolves after the camera has
 * reported a few frames with { control, requested, achieved, clamped,
 * reason, supported, fpsExpected, readback }. Nothing per frame when off.
 */
export function setPro(control, value = null) { return native ? native.setPro(control, value) : missing(); }
/** The camera's current exposure and colour as the HAL reports them (for Match cameras): { iso, shutterMs, wbKelvin, colorGains, focusDiopters }. */
export function proRead() { return native ? native.proRead() : missing(); }
/**
 * The show's frame plan (src/spike/orientation.js orientationPlan): the
 * orientation and the content rotation it needs, degrees clockwise. The
 * next frame is upright in it, with no re-orientation from device rotation
 * or gravity afterwards. Resolves with { orientation, rotation, width,
 * height, correction, builtInRotation } or { refused, reason }.
 */
export function setOrientation(orientation, desiredRotation) { return native ? native.setOrientation(orientation, desiredRotation) : missing(); }
/** One gravity reading for the setup mount check: { available, x, y, z, sensor, chosen } (classify with src/spike/orientation.js). Never called during a show. */
export function gravityCheck() { return native ? native.gravityCheck() : missing(); }
export function cancelMove() { return native ? native.cancelMove() : missing(); }
export function resetFraming() { return native ? native.resetFraming() : missing(); }
export function getState() { return native ? native.getState() : null; }
export function cost() { return native ? native.cost() : null; }
export function writeGzip(path, text) { return native ? native.writeGzip(path, text) : missing(); }
export function uploadFile(path, url, contentType, headers = {}) { return native ? native.uploadFile(path, url, contentType, headers) : missing(); }
export function addStateListener(fn) { return native ? native.addListener('onState', fn) : { remove() {} }; }

/**
 * Install or update the artist's vocal chain.
 *
 * `config` comes from nativeChainConfig() in lib/audio/dsp.js. There is
 * no enable flag: the effects switch is the crossfade inside the config
 * (processedGain and bypassGain, one of them zero), so the loop runs
 * whenever a config exists. That is what lets the input meter report a
 * level with effects off, which is the state an artist checking their
 * microphone is usually in. Every value in it is already in the units the native
 * loop uses: dB converted to linear gain, filter coefficients rather
 * than a frequency, delay lengths in samples. Nothing is computed on
 * the other side.
 *
 * Resolves `{ ok: false, error }` rather than rejecting when the chain
 * cannot be installed: a vocal chain that will not start must never
 * stop a show, and the artist simply goes out dry, which is the pilot's
 * own default anyway.
 */
export function setVocalChain(config) {
  return has('setVocalChain') ? native.setVocalChain(config) : Promise.resolve({ ok: false, error: NOT_ON_THIS_PHONE });
}

/**
 * The chain's state and its meter:
 * { installed, configured, peak, rms, reductionDb, sampleRate, channels }.
 *
 * `peak` and `reductionDb` are the highest since the LAST call and are
 * cleared by it, so a screen polling at 10 Hz still sees every syllable
 * of speech that passed at 100 frames a second. `rms` is the most recent
 * frame's, which is what a steady bar should follow.
 *
 * Levels are 0..1 on the sample scale, not dB: the screen decides how to
 * draw them.
 */
export function vocalChainState() {
  return has('vocalChainState') ? native.vocalChainState() : Promise.resolve({ installed: false, configured: false, capturing: false });
}

/**
 * The microphone when nothing is broadcasting.
 *
 * `vocalChainState` measures the audio that actually leaves, which is
 * the right measurement during a show and no measurement at all outside
 * one: the chain is LiveKit's capture post-processor, so it sees frames
 * only while LiveKit is publishing. Settings → Audio and Kit Check are
 * where an artist checks a microphone, and neither is broadcasting, so
 * the meter read silence however loudly they sang.
 *
 * This is a capture of its own for those screens. It publishes nowhere.
 * Exactly one of the two paths may hold the microphone — Android does
 * not reliably give two consumers the same one — and the broadcast
 * always wins: this refuses to start while a show holds the microphone
 * and stops itself if a show takes it. So a screen asks for this one,
 * and reads `capturing` on the chain to know which to believe.
 *
 * `{ ok, source, reason }` from start; `{ running, peak, rms, source,
 * stoppedBecause }` from state, with peak cleared on read as above.
 */
export function startInputMeter() {
  return has('startInputMeter') ? native.startInputMeter() : Promise.resolve({ ok: false, reason: NOT_ON_THIS_PHONE });
}

export function stopInputMeter() {
  return has('stopInputMeter') ? native.stopInputMeter() : Promise.resolve({ ok: true });
}

export function inputMeterState() {
  return has('inputMeterState') ? native.inputMeterState() : Promise.resolve({ running: false, peak: 0, rms: 0, source: 'none' });
}

/**
 * Start a headphone delay run.
 *
 * `config` comes from nativeSyncConfig() in lib/audio/sync.js — the
 * click train, both bands' filter coefficients and every gate. Nothing
 * is computed on the native side.
 *
 * Resolves `{ ok: false, error }` rather than rejecting, for the same
 * reason the vocal chain does: a check that will not start must never
 * stop a show, and must never be mistaken for a measurement of zero.
 */
export function startSyncCalibration(config) {
  return has('startSyncCalibration') ? native.startSyncCalibration(config) : Promise.resolve({ ok: false, error: NOT_ON_THIS_PHONE });
}

/** { running, rep, repCount, results } — results is the per-rep offsets in ms, null where nothing was heard. */
export function syncCalibrationState() {
  return has('syncCalibrationState') ? native.syncCalibrationState() : Promise.resolve({ running: false, rep: -1, results: [] });
}

export function cancelSyncCalibration() {
  return has('cancelSyncCalibration') ? native.cancelSyncCalibration() : Promise.resolve({ ok: true });
}

/**
 * Decode a backing track so it can be mixed into the published audio.
 *
 * `path` is a local file. Decoding happens off both the main and the
 * audio thread; the promise resolves with the file's own sample rate and
 * duration, which JavaScript needs to compute the resample ratio
 * (lib/audio/tracks.js resampleRatio). Getting that ratio wrong runs the
 * track a few percent fast, which nobody hears over four bars and which
 * puts every cue in the song out by the end of it.
 */
export async function loadBackingTrack(path, maxSeconds) {
  if (!has('loadBackingTrack')) return { ok: false, error: NOT_ON_THIS_PHONE };
  // An older app's version of this function takes the path alone and
  // rejects a second value outright. Asked for in words instead.
  if (!audioAppIsCurrent()) return { ok: false, error: OLD_APP_MESSAGE, outdated: true };
  try {
    return await native.loadBackingTrack(path, Number(maxSeconds) || 0);
  } catch (e) {
    // Never thrown at a screen: a track that will not load is a
    // sentence under the button, not a red box over the app.
    return { ok: false, error: String(e?.message || e) };
  }
}

/**
 * The transport, both gains and the headphone delay — from
 * nativeTrackConfig() in lib/audio/tracks.js. Optionally seeks, and a
 * seek in the same message is applied before the transport.
 *
 * Playing a track now plays it to the ARTIST as well as mixing it into
 * the broadcast. Before 30 November it did only the second, so pressing
 * play was silent to the person performing.
 */
export function setBackingTrack(config) {
  return has('setBackingTrack') ? native.setBackingTrack(config) : Promise.resolve({ ok: false, error: NOT_ON_THIS_PHONE });
}

/**
 * { loaded, positionSeconds, durationSeconds, playing, ended,
 *   reachingBroadcast, monitorError } — the playhead as the artist hears
 * it, and separately whether viewers are getting it.
 */
export function backingTrackState() {
  return has('backingTrackState')
    ? native.backingTrackState()
    : Promise.resolve({ loaded: false, positionSeconds: 0, durationSeconds: 0 });
}

/**
 * The SHA-256 of a file, computed natively in a 64 KB loop.
 *
 * Resolves `{ ok, sha256 }`, or `{ ok: false }` where the native side
 * cannot do it (an iPhone today), so the caller can fall back to
 * reading the file in JavaScript rather than failing.
 */
export function sha256OfFile(uri) {
  return has('sha256OfFile') ? native.sha256OfFile(uri) : Promise.resolve({ ok: false, error: NOT_ON_THIS_PHONE });
}

/**
 * Everything about sound on this phone in one read: the microphone
 * permission, which capture is open and whether frames are arriving,
 * the track, the delay check, where sound is leaving. For the
 * diagnostics readout in Settings → Audio.
 */
export function audioDiagnostics() {
  return has('audioDiagnostics') ? native.audioDiagnostics() : Promise.resolve({ available: false });
}

/**
 * Turn the artist's own monitor on or off: their voice, through the
 * vocal chain, in their earphones. Outside a show only.
 *
 * `earphonesConfirmed` is the artist saying their earphones are in when
 * the phone cannot see any. Resolves { ok, on, route } or
 * { ok: false, reason } with one of the codes lib/audio/monitor.js
 * turns into a sentence. A build with no monitor in it answers
 * 'unavailable' rather than throwing, so newer screens on an older app
 * say so instead of breaking.
 */
export function setVoiceMonitor(on, earphonesConfirmed = false) {
  return has('setVoiceMonitor')
    ? native.setVoiceMonitor(Boolean(on), Boolean(earphonesConfirmed))
    : Promise.resolve(on ? { ok: false, reason: 'unavailable' } : { ok: true, on: false });
}

export function unloadBackingTrack() {
  return has('unloadBackingTrack') ? native.unloadBackingTrack() : Promise.resolve({ ok: true });
}
