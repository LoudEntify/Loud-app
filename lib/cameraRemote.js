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

/** The frame rates a camera can be asked for from the controller. */
export const FRAME_RATES = Object.freeze([30, 60]);
export const MOVE_TYPES = Object.freeze(['zoom', 'pan', 'bop', 'dolly']);
export const MOVE_EASINGS = Object.freeze(['linear', 'ease-in-out', 'ease-out']);
export const MOVE_DOLLY_DIRECTIONS = Object.freeze(['in', 'out']);
/** What the phone's report says it understands. 2: dolly, the options on a pan and a bop, and a note back when a move could not be done. */
export const REMOTE_VERSION = 2;
export const MOVE_PAN_DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);
export const MOVE_BOP_DIRECTIONS = Object.freeze(['left', 'right', 'up', 'down', 'left-right', 'up-down']);
export const MOVE_MS = Object.freeze({ min: 200, max: 15000 });
const ms = (v, d) => Math.round(Math.min(MOVE_MS.max, Math.max(MOVE_MS.min, num(v) ?? d)));

/**
 * A move: something the camera does once, over time, as opposed to a
 * setting it holds. The three the device tests proved (lib/camera/
 * zoomPlan.js): a moving zoom to a target, a pan, and a bop on the beat.
 * And the dolly as agreed on 15 and 21 Oct: a zoom set beforehand that
 * runs while the person holding the camera walks. Null when it is not
 * one of those.
 *
 * Since 13 Dec each carries its options (lib/techniques.js):
 *   zoom   easing
 *   pan    degree: how far, as a share of what the viewer sees
 *   bop    strength: the preset's feel
 *   pan and bop   prepare: move in to 1.5x first when the camera is
 *          wider, since below that neither has room to move in
 *   dolly  direction 'in' | 'out', leadMs: the count before it starts
 * An option that is missing or out of range is left out or pulled into
 * range, so the phone's own defaults apply.
 */
export function cleanMove(input) {
  if (!input || typeof input !== 'object' || !MOVE_TYPES.includes(input.type)) return null;
  if (input.type === 'zoom') {
    const to = num(input.to);
    if (to == null || to < ZOOM_FLOOR || to > ZOOM_CEILING) return null;
    const out = { type: 'zoom', to: round1(to), durationMs: ms(input.durationMs, 4000) };
    if (MOVE_EASINGS.includes(input.easing)) out.easing = input.easing;
    return out;
  }
  if (input.type === 'dolly') {
    if (!MOVE_DOLLY_DIRECTIONS.includes(input.direction)) return null;
    const lead = num(input.leadMs);
    return { type: 'dolly', direction: input.direction, durationMs: ms(input.durationMs, 5000), leadMs: Math.round(Math.min(5000, Math.max(0, lead ?? 3000))) };
  }
  if (input.type === 'pan') {
    if (!MOVE_PAN_DIRECTIONS.includes(input.direction)) return null;
    const out = { type: 'pan', direction: input.direction, durationMs: ms(input.durationMs, 3000) };
    const degree = num(input.degree);
    if (degree != null) out.degree = Math.round(Math.min(0.3, Math.max(0.04, degree)) * 100) / 100;
    if (input.prepare === true) out.prepare = true;
    return out;
  }
  if (!MOVE_BOP_DIRECTIONS.includes(input.direction)) return null;
  const bpm = num(input.bpm);
  const out = { type: 'bop', direction: input.direction, bpm: Math.round(Math.min(200, Math.max(50, bpm ?? 120))), durationMs: ms(input.durationMs, 4000) };
  const strength = num(input.strength);
  if (strength != null) out.strength = round1(Math.min(2, Math.max(0.2, strength)));
  if (input.prepare === true) out.prepare = true;
  return out;
}

/** A line from the phone about the last thing it was asked: short, plain text, nothing else. */
export function cleanNote(v) {
  if (typeof v !== 'string') return null;
  const text = v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  return text || null;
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
  // 30 or 60 frames a second (Korey, 13 Dec: "bring back the choice of 30
  // or 60 FPS on the devices"). The phone runs 60 only on a lens that
  // can hold it (lib/camera/frameRate.js) and says so when it cannot.
  if (FRAME_RATES.includes(input.fps)) out.fps = input.fps;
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
  // The frame rate is marked the same way. Changing it restarts the
  // camera, and a later request for something else (a zoom, say) must
  // not restart a camera whose rate was since changed on the phone.
  if (clean.fps !== undefined) remote.fpsSeq = seq; else if (Number.isInteger(before.fpsSeq)) remote.fpsSeq = before.fpsSeq;
  if (remote.home === null) delete remote.home;
  return { remote, changed: true };
}

/** A stored `remote` as it is handed out. Null when nothing has been asked. */
export function cleanRemote(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.seq) || raw.seq < 1) return null;
  const out = { ...(cleanRemoteChange(raw) || {}), seq: raw.seq };
  if (out.move && Number.isInteger(raw.moveSeq)) out.moveSeq = raw.moveSeq; else delete out.move;
  if (out.fps !== undefined && Number.isInteger(raw.fpsSeq)) out.fpsSeq = raw.fpsSeq; else delete out.fps;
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
  // The rate the camera is running at, and the rates this lens can hold.
  if (FRAME_RATES.includes(input.fps)) out.fps = input.fps;
  if (Array.isArray(input.rates)) { const rates = FRAME_RATES.filter((f) => input.rates.includes(f)); if (rates.length) out.rates = rates; }
  // Since 13 Dec: what the app understands, and what it has to say about
  // the request it last carried out (a move that could not be done, or
  // one that moved in first). The note belongs to that request only.
  if (Number.isInteger(input.v) && input.v >= 1 && input.v <= 99) out.v = input.v;
  const note = cleanNote(input.note);
  if (note && Number.isInteger(input.noteSeq) && input.noteSeq >= 1) { out.note = note; out.noteSeq = input.noteSeq; }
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
 *   { do: 'lens', facing, flip } | { do: 'turn', turned } | { do: 'fps', fps } | { do: 'zoom', zoom }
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
  // After the lens, because which rates can be held is the lens's own.
  if (r.fps !== undefined && r.fpsSeq === r.seq && r.fps !== (state.fps ?? 30)) steps.push({ do: 'fps', fps: r.fps });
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
  return cleanDeviceState({
    zoom: state.zoom, facing: state.facing, flip: Boolean(state.flip), turned: Boolean(state.turned), limits: state.limits || undefined, seq: appliedSeq || 0,
    fps: state.fps, rates: state.rates?.choices,
    v: REMOTE_VERSION, note: state.note?.text, noteSeq: state.note?.seq,
  });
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
  // A frame rate asked for by an earlier request is not what is being waited for now.
  if (asked.fpsSeq !== asked.seq) delete asked.fps;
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
    // Frames a second: what the camera runs at, and whether its lens can hold 60.
    fps: shown.fps ?? 30,
    canSmooth: Boolean(device?.rates && device.rates.includes(60)),
    // An app from before 13 Dec carries out a zoom, a pan and a bop but
    // not their options, not a dolly, and says nothing when it cannot.
    techniques: Boolean(device && (device.v || 0) >= REMOTE_VERSION),
    // What the phone said about the request on screen, and only that one.
    note: device?.note && remote && device.noteSeq === remote.seq ? device.note : null,
  };
}
