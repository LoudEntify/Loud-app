// lib/audio/tracks.js
// ─────────────────────────────────────────────────────────────
// Cueing a backing track: the transport, the identity rule and the
// balance. Step 2a of docs/ONE_JOURNEY.md.
//
// Korey asked for this twice — "the cue, upload track is not working"
// and "ensure that i can cue track on the app". Uploading was fixed on
// 3 November (PR #45). Cueing was not, and they are different things:
// the file arriving is not the file playing.
//
// ── WHY THIS MODULE EXISTS BEFORE EITHER PLATFORM GETS IT ─────
// The web can already cue a track: components/BackingTrackPanel.jsx,
// 700 lines, performed through in the pilot. The phone cannot, and the
// new web journey does not import the panel. Both of those are about to
// be built, so the rules go in one place FIRST — because the last three
// audio features each turned out to have two copies of their numbers by
// the time anyone looked (docs/DECISIONS.md, 6 November, twice).
//
// What belongs here is anything the two platforms could answer
// differently: when a loaded track may play, what a seek does, whether
// the file on disk is still the file the cue sheet was written against.
// What does not belong here is playback itself — an HTMLAudioElement or
// a Web Audio source on one side, a native player on the other.
//
// Cue CONTENT is already shared, in lib/cueSheetValidation.js. This is
// the transport the cues run against.
//
// Imports nothing, names no platform.
// ─────────────────────────────────────────────────────────────

/** The pilot's own default: the track sits under the voice rather than over it. */
export const TRACK_DEFAULTS = Object.freeze({ volume: 0.8 });

/** What the cue editor's nudge buttons move by, in milliseconds. */
export const NUDGE_STEPS_MS = Object.freeze([-1000, -100, 100, 1000]);

/** m:ss, for a transport readout. */
export function formatClock(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
}

/**
 * m:ss.hh, for a cue time.
 *
 * A cue needs hundredths and a clock does not: a cue sheet is written
 * against a beat. Both formatters lived in a panel each
 * (BackingTrackPanel's formatTime, CueEditorPanel's formatMs) and the
 * two disagreed about padding, so a cue at 1:05.00 read as 1:5.00 in one
 * place.
 */
export function formatCueTime(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '0:00.00';
  const total = n / 1000;
  const m = Math.floor(total / 60);
  return `${m}:${(total % 60).toFixed(2).padStart(5, '0')}`;
}

// ── The identity rule ───────────────────────────────────────────
/**
 * May this file be played under this cue sheet?
 *
 * The rule, from BackingTrackPanel's own comment: if the stored object
 * and its row have diverged, playing it "would put the wrong audio under
 * the artist's cue sheet". A cue sheet is a list of times, and times
 * only mean anything against one recording. A different mix of the same
 * song — one bar longer at the top — moves every cue in the set.
 *
 * So this refuses rather than warns, and it refuses the UNKNOWN case
 * too: no hash on either side is not evidence that they match.
 */
export function trackIdentityOk({ rowHash, fileHash } = {}) {
  if (!rowHash || !fileHash) return { ok: false, reason: 'unverified' };
  if (rowHash !== fileHash) return { ok: false, reason: 'mismatch' };
  return { ok: true, reason: null };
}

export function describeIdentity(result) {
  if (result?.ok) return null;
  if (result?.reason === 'mismatch') {
    return 'This file is not the one your cue sheet was written against. Your cues would land in the wrong places.';
  }
  return 'We could not check that this is the file your cue sheet was written against, so the cues may not line up.';
}

// ── The transport ───────────────────────────────────────────────
export const TRANSPORT_STATES = Object.freeze(['empty', 'paused', 'playing', 'ended']);

export const newTransport = () => Object.freeze({
  state: 'empty',
  trackId: null,
  durationS: 0,
  positionS: 0,
  volume: TRACK_DEFAULTS.volume,
});

const clampPosition = (s, durationS) => Math.min(Math.max(Number(s) || 0, 0), Math.max(0, durationS));

/**
 * Load a track. It arrives PAUSED, at `positionS`, never playing.
 *
 * That is the pilot's behaviour and its comment says why: an artist who
 * loads a track thirty seconds before a show should not have it start
 * in their ears. It is also the safer default on the phone, where the
 * track will be mixed into the published audio — a track that began on
 * load would go out.
 */
export function loadTrack(transport, { trackId, durationS = 0, positionS = 0 } = {}) {
  const duration = Math.max(0, Number(durationS) || 0);
  return Object.freeze({
    ...transport,
    state: 'paused',
    trackId: trackId ?? null,
    durationS: duration,
    positionS: clampPosition(positionS, duration),
  });
}

/** Unload, keeping the volume the artist set: that is a preference, not a property of the track. */
export function unloadTrack(transport) {
  return Object.freeze({ ...newTransport(), volume: transport?.volume ?? TRACK_DEFAULTS.volume });
}

/**
 * The play/pause toggle, as a decision rather than a boolean flip.
 *
 * An empty transport cannot play, and a track at its end plays from the
 * start rather than refusing — which is what an artist means by pressing
 * play on a finished track.
 */
export function togglePlay(transport) {
  if (!transport || transport.state === 'empty') return transport;
  if (transport.state === 'playing') return Object.freeze({ ...transport, state: 'paused' });
  if (transport.state === 'ended') return Object.freeze({ ...transport, state: 'playing', positionS: 0 });
  return Object.freeze({ ...transport, state: 'playing' });
}

/** Where the playhead goes, clamped to the track. Seeking does not start or stop playback. */
export function seekTo(transport, positionS) {
  if (!transport || transport.state === 'empty') return transport;
  const at = clampPosition(positionS, transport.durationS);
  const state = transport.state === 'ended' && at < transport.durationS ? 'paused' : transport.state;
  return Object.freeze({ ...transport, state, positionS: at });
}

/** The player reporting where it is. Reaching the end is 'ended', not 'paused': they are different to a cue sheet. */
export function reportPosition(transport, positionS) {
  if (!transport || transport.state === 'empty') return transport;
  const at = clampPosition(positionS, transport.durationS);
  if (transport.durationS > 0 && at >= transport.durationS) {
    return Object.freeze({ ...transport, state: 'ended', positionS: transport.durationS });
  }
  return Object.freeze({ ...transport, positionS: at });
}

export function setVolume(transport, volume) {
  const v = Math.min(1, Math.max(0, Number(volume)));
  return Object.freeze({ ...transport, volume: Number.isFinite(v) ? v : TRACK_DEFAULTS.volume });
}

/** May a cue be dropped right now? Either paused or playing — a cue sheet is written both ways. */
export const canDropCue = (transport) => Boolean(transport) && transport.state !== 'empty';

/** The playhead as a cue time, which is what "drop a cue here" means. */
export const playheadMs = (transport) => Math.round((transport?.positionS || 0) * 1000);

/**
 * The gain pair for the voice/track balance.
 *
 * Returned as a pair for the same reason bypassGains is in chain.js: a
 * platform applies BOTH numbers. One slider, two gains, and the voice is
 * never silenced by it — an artist who pushes the balance to the track
 * end is asking for more track, not for their voice to disappear.
 */
export function balanceGains(volume = TRACK_DEFAULTS.volume) {
  const v = Math.min(1, Math.max(0, Number(volume)));
  const track = Number.isFinite(v) ? v : TRACK_DEFAULTS.volume;
  return { trackGain: track, voiceGain: 1 };
}

// ── Mixing a track into what goes out (step 2b) ─────────────────
//
// On the web the pilot's graph joins a `backingTrack` source to
// `outputBus` and Web Audio does the mixing. A phone has no such graph:
// the only place captured audio passes through code we configure is
// LoudVocalChain, so that is where the track has to be mixed in. Which
// means the chain gains a second input, and these are the rules it runs
// on.

/**
 * Cueing a track on a phone REQUIRES headphones, and this is a product
 * rule rather than a preference.
 *
 * The track has to reach two places: the broadcast, and the artist's own
 * ears so they can perform to it. If it reaches their ears through the
 * phone's speaker, the microphone hears it too — so the track goes out
 * twice, once mixed and once as a room recording of itself, a few
 * milliseconds apart. That is not a quality problem, it is a comb filter
 * on the whole show.
 *
 * Wired is better still, because Bluetooth delay puts the artist behind
 * their own track, which is what the delay check in lib/audio/sync.js
 * measures and corrects.
 */
export const TRACK_NEEDS_HEADPHONES = true;

export function trackPlaybackAllowed({ headphones = null } = {}) {
  if (headphones === 'wired') return { ok: true, reason: null, warn: null };
  if (headphones === 'bluetooth') {
    return {
      ok: true,
      reason: null,
      warn: 'Bluetooth puts you behind your own track. Run the headphone delay check, or wire them in.',
    };
  }
  return {
    ok: false,
    reason: 'Plug headphones in before cueing a track. Through the speaker, the microphone hears the track too and it goes out twice.',
    warn: null,
  };
}

/**
 * How many track samples to advance per captured sample.
 *
 * A phone captures at 48 kHz and a downloaded track is usually 44.1 kHz,
 * so the two clocks do not agree and something has to resample. Getting
 * this ratio wrong by a factor this small is the worst kind of bug: the
 * track plays a few percent fast, which nobody hears as wrong pitch over
 * four bars, and by the end of a song the cue sheet is seconds out.
 */
export function resampleRatio(fileRate, captureRate) {
  const from = Number(fileRate);
  const to = Number(captureRate);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= 0) return 1;
  return from / to;
}

/** How many track samples a frame of captured audio consumes, at that ratio. */
export const trackSamplesFor = (captureFrames, ratio) =>
  Math.max(0, Math.round((Number(captureFrames) || 0) * (Number(ratio) || 1)));

/**
 * How far a drift of `ppm` puts a track out over a song, in milliseconds.
 *
 * Here so the cost of getting the ratio wrong is a number rather than an
 * argument: 44100/48000 applied as 1 instead of 0.91875 is not a small
 * error, it is the track finishing 24 seconds early in a 5-minute song.
 */
export const driftMsOver = (seconds, ratio) =>
  Math.abs((Number(seconds) || 0) * 1000 * ((Number(ratio) || 1) - 1));

// ── The artist's ears, and the broadcast following them (30 Nov) ──
//
// Until today a track on the phone existed only inside the broadcast: it
// was mixed into the published audio and played to nobody. An artist
// pressed play and heard nothing, which is not a backing track, and
// outside a show nothing advanced at all because the only clock was the
// capture callback.
//
// So there are two consumers of one decoded track now:
//
//   · the MONITOR, which plays it to the artist's headphones and is the
//     master clock, because the artist performs to what they hear;
//   · the BROADCAST MIX, which follows the monitor at a fixed distance
//     behind it.
//
// That distance is the headphone delay (lib/audio/sync.js). The artist
// hears a beat some milliseconds after the phone plays it and their
// voice arrives back some milliseconds after they sing, so by the time a
// sung note is in a captured frame the monitor is already further on.
// Mixing the track at the monitor's position would put the voice late
// against it for every viewer. Mixing it at monitor minus delay is what
// lines them up, and it is the whole of what "applying" the delay check
// means.
//
// The two run on different threads, and the monitor's playhead is only
// reported in steps: the audio system consumes a buffer at a time, so
// the number jumps forward by up to about 20 ms and then sits still.
// Copying it each frame would make the mix stutter by a step's worth.
//
// But a stepped playhead has one useful property: it is never AHEAD of
// the truth. It is exactly right at the instant of each step and falls
// behind until the next one. So the estimate free-runs at the nominal
// rate and is only ever pushed UP to the reported value — the upper
// envelope of the staircase, which is the real playhead. A very small
// leak keeps the free-run fractionally slow, so that if the capture
// clock runs faster than the playout clock the estimate sags back onto
// the envelope instead of creeping ahead of it for ever.
//
// The headphone delay check times its clicks with this same function,
// so the measurement and the thing it corrects share one definition of
// "where the monitor is" and whatever small bias the estimate has
// cancels between them.

/** How the broadcast mix follows the monitor. */
export const MIX_FOLLOW = Object.freeze({
  /** Further out than this is not jitter, it is a seek, a pause or a glitch: jump. */
  resyncMs: 80,
  /**
   * How much slower than nominal the estimate free-runs: 0.05%, under
   * one cent of pitch. It has to exceed any real mismatch between a
   * phone's capture and playout clocks, which is tens of parts per
   * million, and it does by a factor of ten.
   */
  leak: 0.0005,
});

/** What the artist hears the track at. Their phone's volume keys are the real control. */
export const MONITOR_GAIN = 1;

/**
 * One captured frame of following the monitor.
 *
 * Pure, and written to be transcribed: LoudBackingTrack.kt and
 * LoudSyncCalibration.kt run exactly this arithmetic per frame, and
 * tests/audio-tracks.test.mjs pushes a stepped playhead through this
 * function to prove it lands on the real one.
 *
 * @param state  { est, synced } — the estimate of the monitor's playhead
 *               (SOURCE samples) at the start of this frame, and whether
 *               it has locked on yet.
 * @param input  { head, delaySamples, ratio, count, rate }
 *               head: the monitor's reported playhead in source samples,
 *                     or a negative number when it is not playing.
 *               ratio: source samples per captured sample.
 *               count: captured samples in this frame.
 *               rate: the source sample rate.
 * @returns { start, step, est, synced, playing } — read `count` samples
 *          from `start`, advancing by `step` each; `est` is the estimate
 *          for the start of the NEXT frame.
 */
export function followStep(state, { head, delaySamples = 0, ratio = 1, count = 0, rate = 44100 } = {}) {
  if (!(head >= 0)) return { start: 0, step: 0, est: state?.est ?? 0, synced: false, playing: false };
  const resync = (MIX_FOLLOW.resyncMs / 1000) * rate;
  let est = state?.est ?? 0;
  if (!state?.synced || Math.abs(head - est) > resync) est = head;
  else if (head > est) est = head;
  const step = ratio * (1 - MIX_FOLLOW.leak);
  return { start: est - delaySamples, step, est: est + step * count, synced: true, playing: true };
}

/**
 * Everything the native mixer needs, from the same settings the web's
 * graph uses. Same shape of contract as nativeChainConfig.
 *
 * `delayMs` is the stored headphone delay, already validated by
 * usableDelayMs() in lib/audio/sync.js. Zero means "not measured", and
 * the mix then sits exactly on the monitor.
 */
export function nativeTrackConfig({ transport, fileRate, captureRate, delayMs = 0 }) {
  const t = transport || newTransport();
  const { trackGain, voiceGain } = balanceGains(t.volume);
  const d = Number(delayMs);
  return {
    captureRate,
    fileRate,
    ratio: resampleRatio(fileRate, captureRate),
    trackGain,
    voiceGain,
    monitorGain: MONITOR_GAIN,
    playing: t.state === 'playing',
    positionS: t.positionS,
    delayMs: Number.isFinite(d) && d > 0 ? d : 0,
    resyncMs: MIX_FOLLOW.resyncMs,
    leak: MIX_FOLLOW.leak,
  };
}

/** One line for the transport, so both platforms label it the same. */
export function describeTransport(transport) {
  if (!transport || transport.state === 'empty') return 'No track loaded.';
  const at = `${formatClock(transport.positionS)} / ${formatClock(transport.durationS)}`;
  if (transport.state === 'playing') return `Playing — ${at}`;
  if (transport.state === 'ended') return `Finished — ${formatClock(transport.durationS)}`;
  return `Ready — ${at}`;
}

/**
 * The longest track a phone will load, in seconds.
 *
 * The native mixer holds the whole decoded track in memory, because the
 * samples have to be mixed into the broadcast and a streaming player
 * hands none over. Twelve minutes is about 70 MB decoded, which a phone
 * can hold; a 30 MB upload of low-bitrate audio could otherwise be half
 * an hour, which it cannot. The limit is a number here rather than a
 * crash there.
 */
export const MAX_TRACK_SECONDS = 12 * 60;
