// A pretend phone, for looking at the screens in a browser.
const S = (globalThis.__phone = globalThis.__phone || {
  available: true, current: true, meterOpen: false, monitor: false, level: 0.2,
  track: null, playing: false, pos: 0, sync: null, calls: [],
});
const log = (name, ...a) => { S.calls.push([name, ...a]); };
export const available = true;
export const audioAppIsCurrent = () => S.current;
export const OLD_APP_MESSAGE = 'This is an older version of the app, so the audio features will not work yet. Install the newest version, then try again.';
export const survey = async () => ({});
export const start = async () => ({ stream: {}, info: {} });
export const stop = async () => {};
export const move = async (...a) => { log('move', ...a); return { stepsApplied: a[2].length }; };
export const setPro = async () => ({});
export const proRead = async () => ({});
export const setOrientation = async (...a) => { log('setOrientation', ...a); return {}; };
export const gravityCheck = async () => ({ available: false });
export const cancelMove = async () => {};
export const resetFraming = async () => {};
export const getState = () => ({});
export const cost = () => null;
export const writeGzip = async () => {};
export const uploadFile = async () => {};
export const addStateListener = () => ({ remove() {} });
export const setVocalChain = async (c) => { log('setVocalChain'); return { ok: true }; };
export const vocalChainState = async () => ({ installed: false, configured: false, peak: 0, rms: 0, framesAgoMs: 99999 });
export const startInputMeter = async () => { S.meterOpen = true; log('startInputMeter'); return { ok: true }; };
export const stopInputMeter = async () => { S.meterOpen = false; S.monitor = false; log('stopInputMeter'); return { ok: true }; };
let frames = 0;
export const inputMeterState = async () => { frames += 5; const wob = S.level * (0.6 + 0.4 * Math.abs(Math.sin(Date.now() / 300))); return { running: S.meterOpen, peak: wob, rms: wob / 2, frames, source: 'mic', monitor: { on: S.monitor, stoppedBecause: null } }; };
export const startSyncCalibration = async () => { S.sync = { t0: Date.now() }; log('startSyncCalibration'); return { ok: true }; };
export const syncCalibrationState = async () => {
  if (!S.sync) return { running: false, results: [] };
  const rep = Math.floor((Date.now() - S.sync.t0) / (S.syncStepMs || 250));
  if (rep >= 12) { S.sync = null; return { running: false, rep: 12, repCount: 12, results: S.syncResults || [84, 86, 88, 85, 87, 86, 85, 88, 86, 87] }; }
  return { running: true, rep, repCount: 12, results: [] };
};
export const cancelSyncCalibration = async () => { S.sync = null; log('cancelSyncCalibration'); };
export const loadBackingTrack = async (path) => { S.track = path; S.pos = 0; return { ok: true, sampleRate: 44100, durationSeconds: 294 }; };
export const setBackingTrack = async (cfg) => { S.playing = Boolean(cfg?.playing); log('setBackingTrack', cfg); return { ok: true }; };
export const backingTrackState = async () => { if (S.playing) S.pos += 0.25; return { loaded: Boolean(S.track), playing: S.playing, positionSeconds: S.pos, heard: S.playing, onAir: false, finished: false }; };
export const unloadBackingTrack = async () => { S.track = null; S.playing = false; };
export const sha256OfFile = async () => 'abc';
export const audioDiagnostics = async () => ({});
export const setVoiceMonitor = async (on, confirmed) => { log('setVoiceMonitor', on, confirmed); if (on && !confirmed && S.speaker) return { ok: false, reason: 'speaker' }; S.monitor = Boolean(on); return { ok: true, on: S.monitor, route: 'wired' }; };
