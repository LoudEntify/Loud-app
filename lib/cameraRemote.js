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

/** A request body → only the changes that mean something. Null when none do. */
export function cleanRemoteChange(input) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  const zoom = num(input.zoom);
  if (zoom != null && zoom >= ZOOM_FLOOR && zoom <= ZOOM_CEILING) out.zoom = round1(zoom);
  if (input.facing === 'front' || input.facing === 'back') out.facing = input.facing;
  if (typeof input.flip === 'boolean') out.flip = input.flip;
  if (typeof input.turned === 'boolean') out.turned = input.turned;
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
  return { remote: { ...kept, ...clean, seq: (Number.isInteger(before.seq) && before.seq > 0 ? before.seq : 0) + 1 }, changed: true };
}

/** A stored `remote` as it is handed out. Null when nothing has been asked. */
export function cleanRemote(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.seq) || raw.seq < 1) return null;
  return { ...(cleanRemoteChange(raw) || {}), seq: raw.seq };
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
    if (lensChanges || zoom !== state.zoom) steps.push({ do: 'zoom', zoom });
  }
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
  const shown = settled ? (device || {}) : { ...(device || {}), ...remote };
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
