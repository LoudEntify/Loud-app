// lib/cameraLink.js
// ─────────────────────────────────────────────────────────────
// A device that has joined as a camera: the rules it lives by.
//
// Korey, 1 Dec: "When I click add camera, the added camera device should
// default to a camera only mode without access to other settings, while
// the main device has all the settings. Main device can be a tablet, a
// phone or a computer. This role assignment makes camera pairing easy."
//
// Three decisions live here, with no React and no phone in them:
//
//   1. Which job the next camera gets, so nobody is asked.
//   2. What a camera does with each answer from the server while it
//      waits: stay, follow the artist into the show, or stop.
//   3. What a typed code looks like.
//
// ── THE GAP NUMBER 2 CLOSES ───────────────────────────────────
// The browser's camera page has always asked /api/camfeed/session every
// few seconds. That is how a camera paired during kit check follows the
// artist into the show room when they go live, and how the main device
// knows the camera is still there. The app's camera screen never asked.
// So a second phone paired from the app stayed in the rehearsal room
// when the show started, its 20-minute pass ran out, and the server
// stopped counting it as alive. Two phones could rehearse together and
// could not do a show together.
//
// Imports nothing, so it runs in plain Node.
// ─────────────────────────────────────────────────────────────

/** The jobs an added camera can hold, in the order they are given out. */
export const ADDED_CAMERA_ROLES = Object.freeze(['close', 'side']);

/** This device plus the added ones. */
export const MAX_CAMERAS = 1 + ADDED_CAMERA_ROLES.length;

/**
 * The job the next added camera gets, or null when every job is taken.
 *
 * The main device is the main camera. Added devices take Close, then
 * Side: the angles the director can cut to (lib/liveCuts.js). Two
 * devices in one job would be two pictures claiming one cut, which is a
 * coin toss on air, so a job that is sending is not given out again.
 *
 * `rolesSending` is the roles of the added cameras that are sending now.
 */
export function nextCameraRole(rolesSending = []) {
  const taken = new Set((Array.isArray(rolesSending) ? rolesSending : []).filter(Boolean));
  return ADDED_CAMERA_ROLES.find((r) => !taken.has(r)) || null;
}

const ROLE_NAME = Object.freeze({ wide: 'Main camera', main: 'Main camera', close: 'Close camera', side: 'Side camera' });
/** What a camera-only device calls itself at the top of its screen. */
export const cameraTitle = (role) => ROLE_NAME[role] || 'Camera';

/**
 * Every camera a device can be added as, in the order the choice shows
 * them. The stored names are the pairing roles: 'wide' is the Main
 * camera (lib/rig.js).
 *
 * Korey, 13 Dec: "Add camera is adding only close camera at every point
 * in time. No wide, or other camera options." Until then the job was
 * never asked: Close, then Side, and Main was never on offer, so an
 * artist running the show from a computer could not make a phone the
 * camera they perform to. Now the person chooses, and the job that
 * makes most sense is already chosen when the panel opens.
 */
export const CAMERA_JOBS = Object.freeze([
  { role: 'wide', label: 'Main', note: 'The camera you perform to: the whole stage.' },
  { role: 'close', label: 'Close', note: 'Tight on your face or your hands.' },
  { role: 'side', label: 'Side', note: 'Off to one side of you.' },
]);

const heldSet = (rolesHeld) => new Set((Array.isArray(rolesHeld) ? rolesHeld : []).filter(Boolean).map((r) => (r === 'main' ? 'wide' : r)));

/**
 * The choice as the panel draws it: every job, and whether a camera
 * that is connected now already holds it. A job that is held cannot be
 * chosen: two pictures claiming one cut is a coin toss on air.
 */
export function cameraChoices(rolesHeld = []) {
  const held = heldSet(rolesHeld);
  return CAMERA_JOBS.map((j) => ({ ...j, title: cameraTitle(j.role), taken: held.has(j.role) }));
}

/**
 * The job chosen when the panel opens, or null when every job is held.
 *
 * `mainHere` is whether the device doing the adding is the camera the
 * artist performs to. A phone is (so the first added camera is Close,
 * as it always was). A computer is the controller's desk, and its
 * webcam is a poor main camera, so the first phone added from the
 * website is offered as Main.
 */
export function firstCameraChoice(rolesHeld = [], { mainHere = true } = {}) {
  const held = heldSet(rolesHeld);
  const order = mainHere ? ['close', 'side', 'wide'] : ['wide', 'close', 'side'];
  return order.find((r) => !held.has(r)) || null;
}

/** The line under the choice when a phone is about to become Main from a device that has its own camera. */
export const MAIN_MOVES_LINE = 'This device\'s own camera then becomes a second angle.';

export const CAMERAS_FULL_LINE = 'You have a Main, a Close and a Side camera, which is every camera a show can cut between. Stop one of them being a camera to add another.';


/**
 * A code as typed, made into the code the server knows. People type
 * spaces, dashes and lower case; a scanned link carries it after
 * "code=". Returns '' for anything that cannot be a code.
 */
export function cleanPairCode(input) {
  const raw = String(input ?? '');
  const fromLink = (raw.match(/code=([A-Za-z0-9-]+)/) || [])[1];
  const code = (fromLink || raw).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return code.length >= 4 && code.length <= 12 ? code : '';
}

/** "482913" as "482 913", for reading across a room. */
export function spacedCode(code) {
  const c = String(code ?? '');
  if (c.length < 5) return c;
  const half = Math.ceil(c.length / 2);
  return `${c.slice(0, half)} ${c.slice(half)}`;
}

/** What a redeemed code gives a device to remember, or null when the server gave it nothing to come back with. */
export function credentialFrom(redeemed) {
  const pairingId = redeemed?.pairingId;
  const deviceSecret = redeemed?.deviceSecret;
  if (typeof pairingId !== 'string' || !pairingId || typeof deviceSecret !== 'string' || !deviceSecret) return null;
  return { pairingId, deviceSecret };
}

/**
 * One answer from /api/camfeed/session, turned into what to do.
 *
 * `link` is where the camera is now: { room, generation }.
 * `answer` is { ok, status, data } as src/api.js returns it.
 *
 * Returns { action, ... }:
 *   stay    nothing to do. `pass` is a fresh pass to keep for the next
 *           time the camera has to restart (a new lens), because the one
 *           it joined with runs out.
 *   move    the artist went live, or moved room: join `pass.room`.
 *   stop    this device is no longer a camera. `forget` says whether to
 *           throw the credential away; `line` is what to tell the person.
 *   wait    the server could not be asked. Never a reason to stop
 *           sending: the show must not lose a camera to one bad request.
 */
export function cameraLinkStep(link, answer) {
  if (!answer || (!answer.ok && answer.status !== 403)) return { action: 'wait' };
  if (answer.status === 403) {
    return { action: 'stop', forget: true, line: 'This device is no longer paired. Join again from the main device.' };
  }
  const d = answer.data || {};
  if (d.supported === false) return { action: 'wait' };
  if (d.revoked) return { action: 'stop', forget: true, line: 'This camera was removed on the main device.' };
  if (d.ended) return { action: 'stop', forget: true, line: 'The show has ended. Thank you for being a camera.' };
  if (!d.token || !d.room) return { action: 'wait' };

  const pass = { token: d.token, url: d.url, room: d.room, role: d.role || null, context: d.context || 'rehearsal', generation: d.generation ?? 1 };
  const moved = pass.room !== link?.room || pass.generation !== (link?.generation ?? 1);
  return { action: moved ? 'move' : 'stay', pass };
}

/** The badge on a camera-only screen. */
export function cameraBadge({ context, sending }) {
  if (!sending) return { kind: 'soon', text: 'NOT SENDING' };
  return context === 'show' ? { kind: 'live', text: 'ON AIR' } : { kind: 'versus', text: 'REHEARSAL' };
}
