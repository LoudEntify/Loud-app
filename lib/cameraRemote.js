// lib/cameraRemote.js — a paired camera, set from the controller.
//
// Korey, 8 Dec 2026: "the control of the mobile device from the desktop."
//
// A phone paired as a camera has a zoom, a lens (front or back), a mirror
// and a turn. This file is the rules for changing them from somewhere
// else and for knowing what the phone is actually doing. Both ends read
// it: the server (app/api/camfeed/pair and /session), the website's
// board, and the phone (native/src/pairedCameraController.js).
//
// HOW IT TRAVELS. The phone already checks in with the server every few
// seconds to ask which room it should be in. The controller's request is
// stored on the pairing (`remote`) and handed to the phone in that same
// check-in; the phone's own report (`device_state`) goes up in it. So a
// change made on the desktop reaches the phone at its next check-in:
// within about four seconds, and with no new connection to keep open for
// every camera of every show.
//
// EACH CHANGE ONCE. `remote.seq` goes up by one with every change. The
// phone remembers the last one it applied. A change made on the phone
// itself after that is left alone: the controller's request is an
// instruction given at a moment, and the person holding the phone can
// still move the zoom.
//
// Pure. Tested in tests/camera-remote.test.mjs.

export const ZOOM_FLOOR = 0.5;
export const ZOOM_CEILING = 10;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;

export const MOVE_TYPES = Object.freeze(['zoom', 'pan', 'bop']);
export const MOVE_PAN_DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);
export const MOVE_BOP_DIRECTIONS = Object.freeze(['left', 'right', 'up', 'down', 'left-right', 'up-down']);
export const MOVE_MS = Object.freeze({ min: 200, max: 15000 });
const ms = (v, d) => Math.round(Math.min(MOVE_MS.max, Math.max(MOVE_MS.min, num(v) ?? d)));

/**
 * A move: something the camera does once, over time, as opposed to a
 * setting it holds. The three the device tests proved (lib/camera/
 * zoomPlan.js): a moving zoom to a target, a pan, and a bop on the beat.
 * Null when it is not one of those.
 */
export function cleanMove(input) {
  if (!input || typeof input !== 'object' || !MOVE_TYPES.includes(input.type)) return null;
  if (input.type === 'zoom') {
    const to = num(input.to);
    if (to == null || to < ZOOM_FLOOR || to > ZOOM_CEILING) return null;
    return { type: 'zoom', to: round1(to), durationMs: ms(input.durationMs, 4000) };
  }
  if (input.type === 'pan') {
    if (!MOVE_PAN_DIRECTIONS.includes(input.direction)) return null;
    return { type: 'pan', direction: input.direction, durationMs: ms(input.durationMs, 3000) };
  }
  if (!MOVE_BOP_DIRECTIONS.includes(input.direction)) return null;
  const bpm = num(input.bpm);
  return { type: 'bop', direction: input.direction, bpm: Math.round(Math.min(200, Math.max(50, bpm ?? 120))), durationMs: ms(input.durationMs, 4000) };
}

/** A request body → only the changes that mean something. Null when none do. */
export function cleanRemoteChange(input) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  const zoom = num(input.zoom);
  if (zoom != null && zoom >= ZOOM_FLOOR && zoom <= ZOOM_CEILING) out.zoom = round1(zoom);
  if (input.facing === 'front' || input.facing === 'back') out.facing = input.facing;
  if (typeof input.flip === 'boolean') out.flip = input.flip;
  if (typeof input.turned === 'boolean') out.turned = input.turned;
  const move = cleanMove(input.move);
  if (move) out.move = move;
  // Where a moving zoom started, so the camera can be put back when the
  // director leaves it. A number, or null to clear it.
  if (input.home === null) out.home = null;
  else { const home = num(input.home); if (home != null && home >= ZOOM_FLOOR && home <= ZOOM_CEILING) out.home = round1(home); }
  return Object.keys(out).length ? out : null;
}

/** What is stored after a change: everything asked so far, with the count moved on. */
export function mergeRemote(current, change) {
  const clean = cleanRemoteChange(change);
  const before = current && typeof current === 'object' ? current : {};
  if (!clean) return { remote: cleanRemote(before), changed: false };
  const kept = cleanRemoteChange(before) || {};
  // A different lens has its own zoom range and starts wide, as it does on the phone.
  if (clean.facing && kept.facing && clean.facing !== kept.facing && clean.zoom === undefined) delete kept.zoom;
  const seq = (Number.isInteger(before.seq) && before.seq > 0 ? before.seq : 0) + 1;
  const remote = { ...kept, ...clean, seq };
  // A move is done once. It is marked with the count of the request that
  // asked for it; a later request for something else leaves that mark
  // behind, and the phone does not perform the move a second time.
  if (clean.move) remote.moveSeq = seq; else if (Number.isInteger(before.moveSeq)) remote.moveSeq = before.moveSeq;
  if (remote.home === null) delete remote.home;
  return { remote, changed: true };
}

/** A stored `remote` as it is handed out. Null when nothing has been asked. */
export function cleanRemote(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.seq) || raw.seq < 1) return null;
  const out = { ...(cleanRemoteChange(raw) || {}), seq: raw.seq };
  if (out.move && Number.isInteger(raw.moveSeq)) out.moveSeq = raw.moveSeq; else delete out.move;
  return out;
}

/** The phone's report → what is stored. Null when it says nothing usable. */
export function cleanDeviceState(input) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  const zoom = num(input.zoom);
  if (zoom != null && zoom >= ZOOM_FLOOR && zoom <= ZOOM_CEILING) out.zoom = round1(zoom);
  if (input.facing === 'front' || input.facing === 'back') out.facing = input.facing;
  if (typeof input.flip === 'boolean') out.flip = input.flip;
  if (typeof input.turned === 'boolean') out.turned = input.turned;
  const min = num(input.limits?.min); const max = num(input.limits?.max);
  if (min != null && max != null && min >= ZOOM_FLOOR && max <= ZOOM_CEILING && max >= min) out.limits = { min: round1(min), max: round1(max) };
  if (Number.isInteger(input.seq) && input.seq >= 0) out.seq = input.seq;
  return Object.keys(out).length ? out : null;
}

/** Are two reports the same? So the server writes only when the phone's state changed. */
export const sameDeviceState = (a, b) => JSON.stringify(cleanDeviceState(a)) === JSON.stringify(cleanDeviceState(b));

/**
 * On the phone: what to do about the controller's request.
 *
 * @param remote      the `remote` from the check-in (or nothing)
 * @param appliedSeq  the last seq this phone applied
 * @param state       the phone's camera now: { zoom, facing, flip, turned, limits }
 * @returns { seq, steps }  steps are, in the order to do them:
 *   { do: 'lens', facing, flip } | { do: 'turn', turned } | { do: 'zoom', zoom }
 *   | { do: 'move', move }   (last: a move starts from where the settings left the camera)
 * The lens is first because a different lens has a different zoom range;
 * the zoom is held inside the range the phone reports for the lens in use.
 */
export function remoteSteps(remote, appliedSeq = 0, state = {}) {
  const r = cleanRemote(remote);
  if (!r || r.seq <= (appliedSeq || 0)) return { seq: appliedSeq || 0, steps: [] };
  const steps = [];
  const facing = r.facing ?? state.facing;
  const flip = r.flip ?? state.flip;
  const lensChanges = (r.facing !== undefined && r.facing !== state.facing) || (r.flip !== undefined && r.flip !== Boolean(state.flip));
  if (lensChanges) steps.push({ do: 'lens', facing, flip: Boolean(flip) });
  if (r.turned !== undefined && r.turned !== Boolean(state.turned)) steps.push({ do: 'turn', turned: r.turned });
  if (r.zoom !== undefined) {
    // After a change of lens the old range does not apply; the phone clamps to the new one itself.
    const limits = !steps.some((s) => s.do === 'lens' && s.facing !== state.facing) && state.limits ? state.limits : null;
    const zoom = limits ? Math.min(limits.max, Math.max(limits.min, r.zoom)) : r.zoom;
    // A request that is a move leaves the zoom where it is: the move starts from there.
    if (!(r.move && r.moveSeq === r.seq) && (lensChanges || zoom !== state.zoom)) steps.push({ do: 'zoom', zoom });
  }
  if (r.move && r.moveSeq === r.seq) steps.push({ do: 'move', move: r.move });
  return { seq: r.seq, steps };
}

/** What the phone sends up with its check-in. */
export function reportOf(state = {}, appliedSeq = 0) {
  return cleanDeviceState({ zoom: state.zoom, facing: state.facing, flip: Boolean(state.flip), turned: Boolean(state.turned), limits: state.limits || undefined, seq: appliedSeq || 0 });
}

/**
 * For the board: one paired camera's controls, from the list payload.
 *
 * `device` is what the phone last reported and `remote` what was last
 * asked. `settled` is false while a request has not been reported back
 * as applied, so the board can say "Sent" instead of showing a value the
 * phone has not reached.
 */
export function controlView(pairing) {
  const device = cleanDeviceState(pairing?.device) || null;
  const remote = cleanRemote(pairing?.remote);
  const settled = !remote || (device && Number.isInteger(device.seq) && device.seq >= remote.seq);
  // A move in flight is not a setting: the zoom shown stays the phone's own until it reports.
  const asked = remote ? { ...remote } : {};
  if (asked.move) delete asked.zoom;
  const shown = settled ? (device || {}) : { ...(device || {}), ...asked };
  return {
    supported: Boolean(device),          // an app from before this never reports, so it cannot be controlled
    settled: Boolean(settled),
    zoom: shown.zoom ?? 1,
    facing: shown.facing || 'back',
    flip: Boolean(shown.flip),
    turned: Boolean(shown.turned),
    limits: device?.limits || { min: 1, max: 1 },
    canZoom: Boolean(device?.limits && device.limits.max > device.limits.min),
  };
}
