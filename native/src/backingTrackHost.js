// The backing track's transport, outside every component lifecycle.
//
// ── WHY THIS EXISTS, WHICH IS A BUG I SHIPPED ─────────────────
// #58 and #62 put the transport in React state inside
// useBackingTrack(). The samples live in the native module and survive
// anything, so unmounting the console left the track PLAYING into the
// broadcast while the screen's transport went back to "no track
// loaded". Opening the sheet again would then show a stopped transport
// over audible audio, and pressing play would have set `playing` on a
// mixer that was already playing.
//
// components/BackingTrackPanel.jsx had exactly this bug and its header
// records the fix: "It used to hold it in playerRef and stop() it on
// unmount, so any layout change that remounted this panel stopped the
// track and reset the playhead to zero. The player now lives in
// lib/audioHost.js, outside every component lifecycle; everything below
// is a VIEW of it."
//
// I read that comment while lifting the transport rules into
// lib/audio/tracks.js and still put the phone's copy inside a hook. So
// this is the same lesson, learned twice, and the shape here is
// deliberately the web's: one module-level object, a version counter, a
// listener set, and screens as views.
//
// ── WHAT LIVES HERE AND WHAT DOES NOT ─────────────────────────
// Here: which track is loaded, the transport, the file's own sample
// rate. Not here: the samples (the native module), the rules
// (lib/audio/tracks.js), or any UI.
//
// It imports NOTHING, deliberately. The transport starts as null and
// the hook supplies the empty one from lib/audio/tracks.js, so this
// file holds no second definition of what "no track" means AND can be
// tested in plain Node — the Metro alias for @loud/lib does not resolve
// outside a bundle, and a store that cannot be tested is a poor place
// to have just moved a bug to.
const host = {
  transport: null,
  trackId: null,
  fileRate: null,
  // What the screens need to NAME the track and to cue it again: its
  // title, the fingerprint it was checked against, and the artist's own
  // answer about their earphones. Kit check shows the first and saves
  // all three in a setup (lib/kitSetup.js).
  title: null,
  rowHash: null,
  headphones: null,
  // What the phone last said about the track: can the artist hear it,
  // can viewers, and the reason it stopped if it did. Here and not in a
  // hook, so every screen showing the track shows the same answer.
  reach: Object.freeze({ heard: false, onAir: false }),
  error: null,
  identity: null,
  // Bumped on every change so a subscriber can re-render without
  // deep-comparing, exactly as lib/audioHost.js does.
  version: 0,
  // Bumped only when something other than the playhead changes.
  shapeVersion: 0,
};

// ── TWO KINDS OF CHANGE, TWO KINDS OF LISTENER (1 December) ────
// While a track plays, its position changes four times a second and
// nothing else about it changes at all. Every screen that showed the
// track subscribed to "any change", so every one of them re-rendered in
// full four times a second: the Studio library with its whole list, the
// audio settings with all seven controls, the live console with its
// video. Screens here stay mounted underneath each other, so that was
// several whole screens at once, and Korey felt it as buttons that did
// not answer (1 Dec: "the app appears to be lagging").
//
// So there are two subscriptions. SHAPE is what a screen needs: is there
// a track, is it playing, how long is it, how loud. It changes when the
// artist does something. POSITION is the playhead, which only the small
// piece of screen that draws the progress bar needs. A screen subscribes
// to shape; the bar subscribes to everything.
const listeners = new Set();        // every change, the playhead included
const shapeListeners = new Set();   // everything except the playhead

const SHAPE_KEYS = ['state', 'trackId', 'durationS', 'volume'];
const sameShape = (a, b) => a === b || (Boolean(a) && Boolean(b) && SHAPE_KEYS.every((k) => a[k] === b[k]));

function emit(shape) {
  host.version += 1;
  if (shape) host.shapeVersion += 1;
  const call = (fn) => { try { fn(); } catch { /* a bad subscriber must never break audio */ } };
  listeners.forEach(call);
  if (shape) shapeListeners.forEach(call);
}

/** Subscribe to every change, the playhead included. For the progress bar. Returns an unsubscribe function. */
export function subscribeBackingTrack(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Subscribe to everything except the playhead moving. For a screen. Returns an unsubscribe function. */
export function subscribeBackingTrackShape(fn) {
  shapeListeners.add(fn);
  return () => shapeListeners.delete(fn);
}

/**
 * The live host. `transport` is null until a view sets one, which the
 * hook reads as the empty transport.
 */
export const getBackingTrackHost = () => host;
export const getBackingTrackVersion = () => host.version;
export const getBackingTrackShapeVersion = () => host.shapeVersion;

/**
 * Replace the transport.
 *
 * Takes either a transport or a function of the current one, so a caller
 * can express "play from whatever is loaded now" without first reading
 * the host and racing another screen that is doing the same.
 *
 * Returning the transport it was given (or nothing) changes nothing and
 * tells nobody, so "no change" costs no render anywhere.
 */
export function setTransport(next) {
  const value = typeof next === 'function' ? next(host.transport) : next;
  if (!value || value === host.transport) return host.transport;
  const shape = !sameShape(host.transport, value);
  host.transport = value;
  emit(shape);
  return host.transport;
}

export function setLoadedTrack({ trackId = null, fileRate = null, title = null, rowHash = null, headphones = null } = {}) {
  host.trackId = trackId;
  host.fileRate = fileRate;
  host.title = trackId ? title : null;
  host.rowHash = trackId ? rowHash : null;
  host.headphones = trackId ? headphones : null;
  emit(true);
}

/**
 * The artist changed their answer about their earphones for the track
 * that is already loaded. Nothing about the audio changes here: the
 * delay that is applied is the measured one (src/headphoneDelay.js).
 */
export function setTrackHeadphones(headphones) {
  if (!host.trackId || host.headphones === headphones) return;
  host.headphones = headphones;
  emit(true);
}

/**
 * What the phone reported: `reach` ({ heard, onAir }), `error`,
 * `identity`. Only keys that are passed are touched, and a value that
 * has not changed tells nobody.
 */
export function setTrackFacts(patch = {}) {
  let changed = false;
  if ('reach' in patch) {
    const r = { heard: Boolean(patch.reach?.heard), onAir: Boolean(patch.reach?.onAir) };
    if (r.heard !== host.reach.heard || r.onAir !== host.reach.onAir) { host.reach = Object.freeze(r); changed = true; }
  }
  for (const key of ['error', 'identity']) {
    if (key in patch && patch[key] !== host[key]) { host[key] = patch[key] ?? null; changed = true; }
  }
  if (changed) emit(true);
}

/** For tests, and for a sign-out: nothing should carry a track across accounts. */
export function resetBackingTrackHost() {
  host.transport = null;
  host.trackId = null;
  host.fileRate = null;
  host.title = null;
  host.rowHash = null;
  host.headphones = null;
  host.reach = Object.freeze({ heard: false, onAir: false });
  host.error = null;
  host.identity = null;
  emit(true);
}
