// lib/audio/soundFacts.js — the facts about the sound of a show that a
// director can use, measured on the device that is performing.
//
// Korey, 20 Dec 2026: "implement the sound facts beside each decision."
// Planned on 13 Dec ("read the voice where it already is") and named as
// the missing half of the training data on 19 Dec: a decision that says
// "cut to Close at 02:14" teaches a model little unless it also says
// what the voice was doing at 02:14.
//
// WHAT IS MEASURED, from one number the device already has many times a
// second (the level of the microphone after its input gain):
//   level    how loud the voice is, in dB below full scale, smoothed
//   floor    how loud the room is when nobody is singing, which every
//            other fact is judged against, so a quiet room and a loud
//            one give the same answers
//   voice    whether somebody is singing or speaking now, with a short
//            hang so a breath between words is not "stopped"
//   phrases  how long the voice has been going, and how long since it
//            stopped: the end of a phrase is where a director cuts
//   onsets   sudden rises in level: the attacks of words and notes. How
//            many a second is a plain measure of how busy the moment is
//   energy   0 to 1: how far above the room the last few seconds were
//
// WHAT IS NOT: no audio leaves the device and none is kept. The spec's
// standing rule is "not collected, ever: raw audio"
// (docs/DIRECTOR_DATA_SPEC.md). These are a handful of small numbers
// every half second.
//
// OURS: this is thirty lines of arithmetic written here, not a library.
// Ugo, 8 Dec: the audio awareness must be built by us. It is.
//
// The same routine runs on the website (fed from the Web Audio analyser
// about twenty times a second) and on the phone (fed from the vocal
// chain's meter ten times a second), so a show performed from either
// produces the same facts. Nothing here depends on the rate.
//
// Pure. Tested in tests/sound-facts.test.mjs.

export const SOUND_FACTS_V = 1;
export const SOUND_BIN_MS = 500;
/** Half-second bins are sent in chunks of at least this long, so a show writes a row about every twenty seconds, not every heartbeat. */
export const SOUND_CHUNK_MS = 20000;
/** More than this is never held on the device or accepted by the server in one piece (two minutes). */
export const SOUND_MAX_BINS = 240;

const DB_SILENT = -90;
const VOICE_ON_DB = 12;      // this far above the room, the voice is present
const VOICE_OFF_DB = 6;      // falling to this far above it, the voice may have stopped
const VOICE_MIN_DB = -50;    // and never quieter than this, however silent the room
const VOICE_HANG_MS = 400;   // a gap shorter than this is a breath, not the end of a phrase
const ONSET_RISE_DB = 6;     // a rise this sharp is the attack of a word or a note
const ONSET_GAP_MS = 120;    // and two closer than this are one
const WINDOW_MS = 4000;      // "the last few seconds", for energy and for onsets a second
const WARM_UP_MS = 1000;     // the first second, in which the room is learnt

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const int = (v) => Math.round(v);

/** A linear level (0 to 1) as dB below full scale, never below -90. */
export function toDb(rms) {
  const n = Number(rms);
  return n > 0 && Number.isFinite(n) ? clamp(20 * Math.log10(n), DB_SILENT, 0) : DB_SILENT;
}

/** The level of one buffer of samples (-1 to 1), as the Web Audio analyser gives them. */
export function rmsOf(samples) {
  if (!samples || !samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/**
 * The running measure. `push({ t, rms })` with each level reading (t in
 * ms on the device's own clock); `now(t)` for the facts at this moment;
 * `peek(t)` for the half-second bins not yet sent and `commit(n)` once
 * the server has them, so a heartbeat that fails loses nothing.
 */
export function createSoundFacts({ binMs = SOUND_BIN_MS, maxBins = SOUND_MAX_BINS } = {}) {
  let floor = -60;            // the room, in dB. Follows the level down quickly and up slowly
  let smooth = DB_SILENT;     // the level, smoothed over about a fifth of a second
  let lastT = null;
  let voice = false;
  let voiceSince = null;      // when the voice came in
  let quietSince = null;      // when it stopped
  let below = null;           // when the level first dropped under the "off" line
  let lastOnset = -Infinity;
  let firstT = null;          // the first reading, for the second in which the room is learnt
  const recent = [];          // { t, db, onset } for the last few seconds
  const bins = [];            // finished bins: { t, l, v, o }
  let bin = null;             // the bin being filled

  function closeBin() {
    if (!bin || !bin.n) { bin = null; return; }
    bins.push({ t: bin.t, l: int(bin.sum / bin.n), v: bin.voiced * 2 >= bin.n ? 1 : 0, o: bin.onsets });
    while (bins.length > maxBins) bins.shift();
    bin = null;
  }

  function push({ t, rms }) {
    if (!Number.isFinite(t)) return;
    const db = toDb(rms);
    const dt = lastT == null ? 0 : clamp(t - lastT, 0, 1000);
    // A reading from the past, or a clock that jumped: start again from here.
    if (lastT != null && t < lastT) { lastT = t; return; }
    const before = smooth;
    smooth = lastT == null ? db : smooth + (db - smooth) * clamp(dt / 200, 0.05, 1);
    // The room: down at once when it is quieter than believed, up by a
    // decibel every two seconds otherwise, and never above -30.
    // While the voice is present it creeps up five times slower, so a
    // long held note does not become "the room".
    floor = db < floor ? floor + (db - floor) * 0.3 : Math.min(floor + dt / (voice ? 10000 : 2000), -30, db);
    // The first second is spent learning the room: the quietest reading
    // in it is the room, and nothing is called a voice yet. Without this
    // a loud room read as a voice from the start, because the room was
    // assumed to be quiet and took minutes to be found out.
    if (firstT == null) { firstT = t; floor = Math.min(db, -30); }
    const learning = t - firstT < WARM_UP_MS;
    if (learning) floor = Math.min(floor, db, -30);
    const on = Math.max(floor + VOICE_ON_DB, VOICE_MIN_DB);
    const off = Math.max(floor + VOICE_OFF_DB, VOICE_MIN_DB - 4);
    if (learning) { /* no voice yet */ } else if (!voice && db >= on) { voice = true; voiceSince = t; quietSince = null; below = null; }
    else if (voice && db < off) {
      if (below == null) below = t;
      if (t - below >= VOICE_HANG_MS) { voice = false; quietSince = below; voiceSince = null; below = null; }
    } else if (voice) below = null;
    // An onset: a sharp rise, while the level is clear of the room.
    const onset = lastT != null && db - before >= ONSET_RISE_DB && db >= on && t - lastOnset >= ONSET_GAP_MS;
    if (onset) lastOnset = t;
    recent.push({ t, db, onset });
    while (recent.length && t - recent[0].t > WINDOW_MS) recent.shift();
    // Half-second bins on the device's clock.
    const start = Math.floor(t / binMs) * binMs;
    if (bin && bin.t !== start) closeBin();
    if (!bin) bin = { t: start, sum: 0, n: 0, voiced: 0, onsets: 0 };
    bin.sum += db; bin.n += 1; if (voice) bin.voiced += 1; if (onset) bin.onsets += 1;
    lastT = t;
  }

  function now(t = lastT) {
    if (lastT == null || !Number.isFinite(t)) return null;
    const span = recent.length ? Math.max(500, recent[recent.length - 1].t - recent[0].t) : 500;
    const mean = recent.length ? recent.reduce((a, r) => a + r.db, 0) / recent.length : DB_SILENT;
    const onsets = recent.filter((r) => r.onset).length;
    return {
      v: SOUND_FACTS_V,
      age_ms: int(Math.max(0, t - lastT)),
      level: int(smooth),
      floor: int(floor),
      voice,
      voice_ms: voice && voiceSince != null ? int(lastT - voiceSince) : 0,
      quiet_ms: !voice && quietSince != null ? int(lastT - quietSince) : 0,
      onsets: Math.round((onsets / (span / 1000)) * 10) / 10,
      // How far above the room the last few seconds were: 30 dB above it is "full".
      energy: Math.round(clamp((mean - floor) / 30, 0, 1) * 100) / 100,
    };
  }

  /** The finished bins not yet sent, oldest first, with how long ago the first one began. */
  function peek(t = lastT, { atLeastMs = SOUND_CHUNK_MS } = {}) {
    if (!bins.length || !Number.isFinite(t)) return null;
    if (bins.length * binMs < atLeastMs) return null;
    return { v: SOUND_FACTS_V, bin_ms: binMs, from_ago_ms: int(Math.max(0, t - bins[0].t)), n: bins.length, b: bins.map((x) => [x.l, x.v, x.o]) };
  }
  function commit(n) { bins.splice(0, Math.max(0, Math.min(bins.length, Number(n) || 0))); }
  function reset() { bins.length = 0; recent.length = 0; bin = null; lastT = null; firstT = null; voice = false; voiceSince = null; quietSince = null; below = null; smooth = DB_SILENT; floor = -60; lastOnset = -Infinity; }
  return { push, now, peek, commit, reset, pending: () => bins.length };
}

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null);

/** The facts at a moment, as a stranger might have sent them: the known fields, in range, or null. */
export function cleanSoundNow(input) {
  if (!input || typeof input !== 'object' || input.v !== SOUND_FACTS_V) return null;
  const level = num(input.level, DB_SILENT, 0);
  if (level == null) return null;
  return {
    v: SOUND_FACTS_V,
    age_ms: int(num(input.age_ms, 0, 60000) ?? 0),
    level: int(level),
    floor: int(num(input.floor, DB_SILENT, 0) ?? DB_SILENT),
    voice: input.voice === true,
    voice_ms: int(num(input.voice_ms, 0, 3600000) ?? 0),
    quiet_ms: int(num(input.quiet_ms, 0, 3600000) ?? 0),
    onsets: Math.round((num(input.onsets, 0, 20) ?? 0) * 10) / 10,
    energy: Math.round((num(input.energy, 0, 1) ?? 0) * 100) / 100,
  };
}

/** A chunk of half-second bins, checked the same way. Null when it is not one. */
export function cleanSoundBins(input) {
  if (!input || typeof input !== 'object' || input.v !== SOUND_FACTS_V || !Array.isArray(input.b)) return null;
  if (!input.b.length || input.b.length > SOUND_MAX_BINS) return null;
  const binMs = num(input.bin_ms, 100, 5000);
  const ago = num(input.from_ago_ms, 0, 600000);
  if (binMs == null || ago == null) return null;
  const b = [];
  for (const row of input.b) {
    if (!Array.isArray(row)) return null;
    const l = num(row[0], DB_SILENT, 0);
    if (l == null) return null;
    b.push([int(l), row[1] ? 1 : 0, int(num(row[2], 0, 50) ?? 0)]);
  }
  return { v: SOUND_FACTS_V, bin_ms: int(binMs), from_ago_ms: int(ago), n: b.length, b };
}

/** Where the backing track is, if one is loaded: which track, whether it is playing, and where the music is. */
export function cleanTrackNow(input) {
  if (!input || typeof input !== 'object') return null;
  const hash = typeof input.hash === 'string' && /^[0-9a-f]{16,64}$/i.test(input.hash) ? input.hash.toLowerCase() : null;
  if (!hash) return null;
  return { hash, playing: input.playing === true, position_ms: int(num(input.position_ms, 0, 4 * 3600000) ?? 0) };
}

/** What a heartbeat or a cut may carry about the sound: { now, bins, track }, each checked, any of them null. */
export function cleanSoundReport(input) {
  if (!input || typeof input !== 'object') return null;
  const report = { now: cleanSoundNow(input.now), bins: cleanSoundBins(input.bins), track: cleanTrackNow(input.track) };
  return report.now || report.bins || report.track ? report : null;
}

/** The sound as a decision row carries it: the facts at that moment and where the track was. Null when there are none. */
export function soundBeside(report) {
  const r = cleanSoundReport(report);
  if (!r || (!r.now && !r.track)) return null;
  return { ...(r.now || {}), ...(r.track ? { track: r.track } : {}) };
}
