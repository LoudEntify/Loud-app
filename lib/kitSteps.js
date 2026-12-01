// lib/kitSteps.js
// ─────────────────────────────────────────────────────────────
// Kit check as a walk, not a list.
//
// Korey, 1 Dec: "kit check should follow a sequence and each step has
// its own screen. Once the step is complete it shows a green okay mark,
// and a next or previous button." The list it replaces put seven rows,
// a rig band, an opening-cut picker and a preview on one scrolling
// screen, and every one of them was right and the screen was still
// hard to use.
//
// This file is the DECISION: which steps there are, in what order,
// which of them need the picture sharp, and what mark each one earns
// from the same checks the list used. The screens draw it; they decide
// none of it. Imports nothing, so it runs in plain Node and both
// platforms can share it.
//
// One rule carried over from docs/CLAUDE.md §4: the show must never
// stop. So no step ever blocks Next. A step is ok, still checking, a
// warning, or a stop, and only "no camera at all" is a stop, because a
// show with no picture is not a show.
// ─────────────────────────────────────────────────────────────

/**
 * The six steps, in order. `sharp` is whether the artist needs to see
 * the picture clearly on that step: yes while they set the camera up,
 * no while the screen is showing words and buttons over it.
 */
export const KIT_STEPS = Object.freeze([
  Object.freeze({ key: 'camera', title: 'Camera', sharp: true }),
  Object.freeze({ key: 'cameras', title: 'More cameras', sharp: true }),
  Object.freeze({ key: 'mic', title: 'Microphone', sharp: false }),
  Object.freeze({ key: 'track', title: 'Track and headphones', sharp: false }),
  Object.freeze({ key: 'phone', title: 'Phone ready', sharp: false }),
  Object.freeze({ key: 'ready', title: 'Ready', sharp: false }),
]);

export const STEP_COUNT = KIT_STEPS.length;
export const STEP_KEYS = Object.freeze(KIT_STEPS.map((s) => s.key));

/** Where a step sits, or 0 for anything that is not a step. */
export function stepIndex(key) {
  const i = STEP_KEYS.indexOf(key);
  return i < 0 ? 0 : i;
}

/** The step at a position. Out of range is the nearest end, never undefined. */
export function stepAt(index) {
  const n = Number.isFinite(Number(index)) ? Math.round(Number(index)) : 0;
  return KIT_STEPS[Math.min(STEP_COUNT - 1, Math.max(0, n))];
}

export const nextStep = (key) => stepAt(stepIndex(key) + 1).key;
export const previousStep = (key) => stepAt(stepIndex(key) - 1).key;
export const isFirstStep = (key) => stepIndex(key) === 0;
export const isLastStep = (key) => stepIndex(key) === STEP_COUNT - 1;

/** "Step 3 of 6". */
export const stepLabel = (key) => `Step ${stepIndex(key) + 1} of ${STEP_COUNT}`;

/**
 * The bar across the top: one segment per step, each 'done', 'here' or
 * 'ahead'. Position only. Whether a step PASSED is its mark, not this.
 */
export function progressSegments(key) {
  const at = stepIndex(key);
  return KIT_STEPS.map((s, i) => (i < at ? 'done' : i === at ? 'here' : 'ahead'));
}

// ── Marks ──────────────────────────────────────────────────────
// ok        green tick
// checking  still measuring; says so, and is not a failure
// warn      orange: worth fixing, the show can go on
// stop      red: there is no show without this (no camera at all)
export const MARKS = Object.freeze(['ok', 'checking', 'warn', 'stop']);

const worst = (marks) => {
  const order = ['stop', 'warn', 'checking', 'ok'];
  for (const m of order) if (marks.includes(m)) return m;
  return 'ok';
};

/** A row's own status ('ready' | 'checking' | 'fix' | 'skipped') as a mark. */
export function markOfCheck(check) {
  switch (check?.status) {
    case 'ready': return 'ok';
    case 'checking': return 'checking';
    case 'fix': return 'warn';
    case 'skipped': return 'warn';
    default: return 'checking';
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The camera step: is there a picture from this device.
 *
 * `picture` is 'live' | 'starting' | 'blocked' | 'failed'.
 */
export function cameraStepState({ picture = 'starting', error = null } = {}) {
  if (picture === 'live') return { mark: 'ok', line: 'Picture looks good' };
  if (picture === 'blocked') return { mark: 'stop', line: 'Allow camera access to see your picture' };
  if (picture === 'failed') return { mark: 'warn', line: error || 'Your camera did not start. Try again.' };
  return { mark: 'checking', line: 'Starting your camera' };
}

/**
 * The cameras step. `ready` is how many cameras are sending, this
 * device included. One is enough, and the line says so, because an
 * artist with one phone should not feel they are missing something.
 */
export function camerasStepState({ ready = 0 } = {}) {
  const n = Math.max(0, Math.floor(Number(ready) || 0));
  if (n === 0) return { mark: 'stop', line: 'No camera is sending yet.' };
  if (n === 1) return { mark: 'ok', line: '1 camera ready. One is enough.' };
  return { mark: 'ok', line: `${plural(n, 'camera')} ready.` };
}

/** The microphone step is the mic row's own verdict, as a mark. */
export function micStepState({ check = null } = {}) {
  return { mark: markOfCheck(check), line: check?.detail || 'Listening for your voice' };
}

/**
 * Track and headphones.
 *
 * No track is a fine answer: plenty of shows have none. With a track,
 * what matters is whether the artist's voice and the track will reach
 * viewers together. Wired earphones add nothing worth correcting.
 * Bluetooth does, so Bluetooth with no measurement is the one warning.
 *
 * `delayMs` is null when nothing has been measured on this device.
 */
export function trackStepState({ hasTrack = false, headphones = null, delayMs = null } = {}) {
  const measured = Number.isFinite(Number(delayMs)) && delayMs != null;
  if (!hasTrack) {
    return { mark: 'ok', line: 'No track for this show', needsSync: false };
  }
  if (measured) {
    const ms = Math.round(Number(delayMs));
    return { mark: 'ok', line: ms > 0 ? `In sync, ${ms} ms` : 'In sync, no delay', needsSync: false };
  }
  if (headphones === 'bluetooth') {
    return { mark: 'warn', line: 'Not synced yet', needsSync: true };
  }
  if (headphones === 'wired') {
    return { mark: 'ok', line: 'Wired, no delay to correct', needsSync: false };
  }
  return { mark: 'warn', line: 'Tell us which earphones you are using', needsSync: false };
}

/** The phone step: the worst of connection, power and Do Not Disturb. */
export function phoneStepState({ checks = {} } = {}) {
  const rows = ['connection', 'charging', 'dnd'].map((k) => ({ key: k, mark: markOfCheck(checks[k]), line: checks[k]?.detail || '' }));
  const mark = worst(rows.map((r) => r.mark));
  const first = rows.find((r) => r.mark === mark);
  return { mark, line: mark === 'ok' ? 'Phone ready' : first?.line || 'Still checking', rows };
}

/**
 * Every step's mark and line in one call, from the same facts the
 * screen holds. The Ready step's own mark is the worst of the others.
 */
export function kitStepStates({ picture, pictureError, camerasReady, checks = {}, hasTrack, headphones, delayMs } = {}) {
  const camera = cameraStepState({ picture, error: pictureError });
  const cameras = camerasStepState({ ready: camerasReady });
  const mic = micStepState({ check: checks.mic_signal });
  const track = trackStepState({ hasTrack, headphones, delayMs });
  const phone = phoneStepState({ checks });
  const ready = { mark: worst([camera.mark, cameras.mark, mic.mark, track.mark, phone.mark]) };
  return { camera, cameras, mic, track, phone, ready };
}

/**
 * The summary on the last step: one row per earlier step, with the
 * words that step earned, each a way back to it.
 */
export function summaryRows(states, { camerasReady = 0 } = {}) {
  if (!states) return [];
  const n = Math.max(0, Math.floor(Number(camerasReady) || 0));
  return [
    { step: 'camera', label: states.camera.mark === 'ok' ? 'Camera' : `Camera: ${states.camera.line}`, mark: states.camera.mark },
    { step: 'cameras', label: n > 0 ? plural(n, 'camera') : 'No camera is sending', mark: states.cameras.mark },
    { step: 'mic', label: states.mic.mark === 'ok' ? 'Microphone' : `Microphone: ${states.mic.line}`, mark: states.mic.mark },
    { step: 'track', label: states.track.mark === 'ok' ? `Track and headphones: ${states.track.line}` : states.track.line, mark: states.track.mark },
    { step: 'phone', label: states.phone.mark === 'ok' ? 'Phone ready' : `Phone: ${states.phone.line}`, mark: states.phone.mark },
  ];
}

/**
 * The last step's verdict. Only a missing camera holds the button back.
 * Everything else is a warning the artist has already been shown.
 */
export function goLiveVerdict(states) {
  if (!states) return { canGo: false, line: 'Still checking.' };
  if (states.camera.mark === 'stop' || states.cameras.mark === 'stop') {
    return { canGo: false, line: 'You need one camera sending before you can go live.' };
  }
  const warnings = ['camera', 'mic', 'track', 'phone'].filter((k) => states[k].mark === 'warn').length;
  if (warnings) return { canGo: true, line: `${plural(warnings, 'thing')} to look at. You can still go on.` };
  if (['camera', 'cameras', 'mic', 'phone'].some((k) => states[k].mark === 'checking')) return { canGo: true, line: 'Still checking. You can go on.' };
  return { canGo: true, line: 'Everything is ready.' };
}

/** A clock time for the footer, "8:00 pm". */
export function clockLabel(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** The line under Go live: when the show is, and what the button does now. */
export function goLiveLine({ show, nowMs = Date.now() } = {}) {
  if (show === undefined) return 'Looking for your next show.';
  if (!show) return 'No show booked. Nothing streams from here.';
  const at = show.slated_at ? Date.parse(show.slated_at) : NaN;
  if (!Number.isFinite(at)) return 'No start time on this show yet.';
  if (at - nowMs <= 0) return 'Your slot has started. Open the countdown and you go live.';
  return `Your show starts at ${clockLabel(at)}.`;
}

// ── Zoom buttons ───────────────────────────────────────────────

/**
 * How much one press of + or − moves the zoom. A lens with real range
 * moves in halves; a camera that can only crop (capped at 1.2x) moves
 * in tenths, or one press would be the whole range.
 */
export const zoomStepFor = (max) => (Number(max) <= 1.5 ? 0.1 : 0.5);

/** The zoom one press away, held inside what the camera can do. */
export function nextZoom(current, direction, limits = { min: 1, max: 1 }) {
  const min = Number.isFinite(Number(limits?.min)) ? Number(limits.min) : 1;
  const max = Math.max(min, Number.isFinite(Number(limits?.max)) ? Number(limits.max) : 1);
  const now = Number.isFinite(Number(current)) ? Number(current) : min;
  const moved = now + Math.sign(Number(direction) || 0) * zoomStepFor(max);
  return Math.min(max, Math.max(min, Math.round(moved * 10) / 10));
}

/** "1.0x". */
export const zoomLabel = (zoom) => `${(Number.isFinite(Number(zoom)) ? Number(zoom) : 1).toFixed(1)}x`;

// ── The cameras step's tiles ───────────────────────────────────

const ROLE_WORD = Object.freeze({ main: 'Main', wide: 'Main', close: 'Close', side: 'Side' });
const CUT_OF_ROLE = Object.freeze({ main: 'main', wide: 'main', close: 'close', side: 'side' });

/**
 * One tile per camera that is SENDING, this device first.
 *
 * `cameras` is what is publishing in the room, each { identity, role }.
 * A pairing code nobody scanned and a phone that stopped are not in the
 * room, so they are not here: Korey asked to see the active camera, the
 * added cameras and an add button, and nothing that is not a camera.
 *
 * `ownLive` covers the moment this device has a picture on screen but
 * its publication has not appeared in the room yet, so the artist's own
 * camera never vanishes from its own list.
 *
 * Each tile: { key, own, title, sub, cut, camera }. `cut` is the console
 * button that shows it, or null for a role the director cannot cut to.
 */
export function sendingTiles({ cameras = [], localIdentity = null, ownLive = false, deviceWord = 'phone' } = {}) {
  const list = (Array.isArray(cameras) ? cameras : []).filter((c) => c && typeof c.identity === 'string' && c.identity);
  const own = localIdentity ? list.find((c) => c.identity === localIdentity) || null : null;
  const tiles = [];
  if (own || ownLive) {
    tiles.push({ key: 'own', own: true, title: `This ${deviceWord}`, sub: ROLE_WORD[own?.role] || 'Main', cut: CUT_OF_ROLE[own?.role] || 'main', camera: own });
  }
  const seen = new Set(own ? [own.identity] : []);
  for (const c of list) {
    if (seen.has(c.identity)) continue;
    // Only devices that were ADDED as cameras ('camfeed-…'). Anything
    // else in the room is this same artist signed in somewhere else (a
    // second phone, an emulator, a browser tab with kit check open),
    // which showed up as an idle camera nobody had added. Korey, 1 Dec:
    // "I still see one idle camera port before I add camera."
    if (!c.identity.startsWith('camfeed-')) continue;
    seen.add(c.identity);
    const word = ROLE_WORD[c.role];
    tiles.push({ key: c.identity, own: false, title: `Camera ${tiles.length + 1}`, sub: word || 'Connected', cut: CUT_OF_ROLE[c.role] || null, camera: c });
  }
  return tiles;
}
