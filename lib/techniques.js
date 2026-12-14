// lib/techniques.js — the camera techniques the controller offers, and
// the options each one takes.
//
// Korey, 13 Dec 2026: "On the controller's shares all the techniques e.g.
// bop, dolly effects and all other effects we simulated and agreed have
// not been implemented. Implement them."
//
// What was agreed, and where:
//   12 Oct  Shots are Wide, Side and Close-up (which camera). In-shots
//           are Wide, Medium close-up and Extreme close-up, made with the
//           device's own zoom. Techniques are zooming in and out (the
//           real lens) and panning up, down, left and right.
//   30 Sep  Moving zoom and pan each have a length the artist sets.
//   21 Oct  The bop: quick pans in a chosen direction with a bounce, on
//           the beat, for a chosen number of seconds. Presets for artists
//           who will not tune it; feel and timing adjustable for those
//           who will.
//   15 Oct  The dolly is done by hand: the person holding the camera
//   21 Oct  walks while a zoom set beforehand runs. Both directions,
//           between the 1x and the 1.5x framing. The simulated dolly
//           (the subject cut out and held) stays off the live show until
//           there is a GPU budget for it.
//
// What the board had before this file: five buttons with no options
// (Push in, Pull out, Pan left, Pan right, Bop), no up or down, no shot
// sizes, no dolly, and a pan or bop asked for below 1.5x did nothing and
// said nothing (lib/camera/zoomPlan.js refuses them there, and the
// refusal was dropped on the phone).
//
// This file is the lists and the arithmetic. No React, no phone: both
// the website's board and the phone's controller can draw from it, and
// lib/cameraRemote.js checks what they send.
//
// Pure. Tested in tests/techniques.test.mjs.

/** Below this zoom a pan or a bop has no room to move in (lib/camera/zoomPlan.js MIN_PAN_ZOOM). */
export const ROOM_TO_MOVE_ZOOM = 1.5;

/**
 * The in-shots: how tight one camera is, set with its own lens.
 *
 * The zooms are starting values chosen on 13 Dec (the 12 Oct decision
 * names the sizes and not the numbers): each is half as tight again as
 * the one before, which is about the step between the sizes on a set.
 */
export const SHOT_SIZES = Object.freeze([
  { key: 'wide', label: 'Wide', zoom: 1 },
  { key: 'medium', label: 'Medium close-up', zoom: 1.5 },
  { key: 'close', label: 'Close-up', zoom: 2 },
  { key: 'extreme', label: 'Extreme close-up', zoom: 3 },
]);

const round1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const okLimits = (l) => (l && Number.isFinite(l.min) && Number.isFinite(l.max) && l.max >= l.min ? l : { min: 1, max: 1 });

/**
 * The shot sizes this lens can make. A size the lens cannot reach is
 * listed and marked, never quietly made into a looser shot: an "extreme
 * close-up" at 2x is not one.
 */
export function shotSizes(limits, zoomNow = 1) {
  const l = okLimits(limits);
  return SHOT_SIZES.map((s) => {
    const zoom = round1(Math.max(l.min, s.zoom));
    const reachable = s.zoom <= l.max + 0.05;
    return { ...s, zoom: reachable ? Math.min(zoom, round1(l.max)) : zoom, reachable, on: reachable && Math.abs(zoomNow - Math.min(zoom, l.max)) < 0.06 };
  });
}

/** How long a move runs, as the board offers it. */
export const ZOOM_LENGTHS_MS = Object.freeze([2000, 4000, 6000, 10000]);
export const PAN_LENGTHS_MS = Object.freeze([2000, 3000, 5000]);
export const BOP_LENGTHS_MS = Object.freeze([2000, 4000, 8000]);
export const DOLLY_LENGTHS_MS = Object.freeze([3000, 5000, 8000]);
/** The count the phone shows before a dolly, so whoever holds it starts walking on time. */
export const DOLLY_LEAD_MS = 3000;
/** A dolly travels between the wide framing and this much tighter (21 Oct: never above 1.5x). */
export const DOLLY_SPAN = 1.5;
/** A lens with less zoom than this over its wide framing cannot show a dolly. */
export const DOLLY_MIN_SPAN = 1.15;

export const seconds = (ms) => `${round1(ms / 1000)} s`;

/** How far a push in or a pull out goes: steps the board offers, kept inside the lens. */
export function zoomTargets(limits, zoomNow = 1) {
  const l = okLimits(limits);
  const all = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5].filter((z) => z >= l.min - 0.01 && z <= l.max + 0.01);
  if (!all.includes(round1(l.max))) all.push(round1(l.max));
  if (!all.includes(round1(l.min))) all.unshift(round1(l.min));
  const now = round1(zoomNow);
  return [...new Set(all)].sort((a, b) => a - b).map((zoom) => ({ zoom, label: `${zoom.toFixed(1)}x`, way: zoom > now + 0.04 ? 'in' : zoom < now - 0.04 ? 'out' : 'here' }));
}

/** How far a pan moves the picture, as a share of what the viewer sees (zoomPlan's `degree`). */
export const PAN_SIZES = Object.freeze([
  { key: 'small', label: 'A little', degree: 0.08 },
  { key: 'medium', label: 'Medium', degree: 0.12 },
  { key: 'large', label: 'A lot', degree: 0.2 },
]);
export const PAN_WAYS = Object.freeze([
  { key: 'left', label: 'Left' }, { key: 'right', label: 'Right' }, { key: 'up', label: 'Up' }, { key: 'down', label: 'Down' },
]);

/**
 * Bop presets (21 Oct: "ship presets for artists who will not bother to
 * tune it, with the feel and timing adjustable for those who want to").
 * `strength` scales how far the picture moves and how hard the zoom
 * punches on each beat (zoomPlan.bopPlan). The direction, tempo and
 * length stay adjustable whichever is chosen.
 */
export const BOP_PRESETS = Object.freeze([
  { key: 'soft', label: 'Soft', note: 'A light sway, for a verse', strength: 0.6 },
  { key: 'standard', label: 'Standard', note: 'The bounce as it was tested', strength: 1 },
  { key: 'hard', label: 'Hard', note: 'A big hit on every beat, for a drop', strength: 1.5 },
]);
export const BOP_WAYS = Object.freeze([
  { key: 'left-right', label: 'Side to side' }, { key: 'up-down', label: 'Up and down' },
  { key: 'left', label: 'Left' }, { key: 'right', label: 'Right' }, { key: 'up', label: 'Up' }, { key: 'down', label: 'Down' },
]);
export const BOP_TEMPOS = Object.freeze([80, 100, 120, 140]);
export const BOP_BPM = Object.freeze({ min: 50, max: 200 });

/**
 * The two dollies. Named by what the lens does, with what the person
 * holding the phone does beside it, because both have to happen.
 */
export const DOLLY_WAYS = Object.freeze([
  { key: 'in', label: 'Lens pushes in', walk: 'walk away from the artist', walks: 'walks away from the artist' },
  { key: 'out', label: 'Lens pulls back', walk: 'walk towards the artist', walks: 'walks towards the artist' },
]);

/** Where a dolly starts and ends on this lens, or why it cannot be done. */
export function dollyRange(limits) {
  const l = okLimits(limits);
  const wide = round1(Math.max(1, l.min));
  const tight = round1(Math.min(l.max, wide * DOLLY_SPAN));
  if (tight < wide * DOLLY_MIN_SPAN) return { ok: false, wide, tight, reason: 'This lens has too little zoom for a dolly.' };
  return { ok: true, wide, tight };
}

export const TECHNIQUE_TABS = Object.freeze([
  { key: 'zoom', label: 'Zoom' }, { key: 'pan', label: 'Pan' }, { key: 'bop', label: 'Bop' }, { key: 'dolly', label: 'Dolly' },
]);

/** What a camera starts with in each technique's options. */
export const TECHNIQUE_DEFAULTS = Object.freeze({
  zoom: { to: null, durationMs: 4000 },
  pan: { direction: 'left', size: 'medium', durationMs: 3000 },
  bop: { preset: 'standard', direction: 'left-right', bpm: 120, durationMs: 4000 },
  dolly: { direction: 'in', durationMs: 5000 },
});

/**
 * The options on screen → the move that is sent (lib/cameraRemote.js
 * cleanMove checks it again on the server). Null when it cannot be done,
 * with `why` for the line under the button.
 *
 * A pan or a bop from the controller carries `prepare`: a camera that is
 * wider than 1.5x moves in to 1.5x first, because below that there is no
 * room to move in and the press would do nothing.
 */
export function techniqueMove(kind, options = {}, { limits = null, zoom = 1 } = {}) {
  const o = { ...(TECHNIQUE_DEFAULTS[kind] || {}), ...options };
  const l = okLimits(limits);
  if (kind === 'zoom') {
    if (l.max <= l.min) return { move: null, why: 'This lens has no zoom to offer.' };
    const to = o.to == null ? NaN : Number(o.to);
    if (!Number.isFinite(to)) return { move: null, why: 'Choose how far.' };
    const target = round1(clamp(to, l.min, l.max));
    if (Math.abs(target - zoom) < 0.05) return { move: null, why: 'The camera is already there.' };
    return { move: { type: 'zoom', to: target, durationMs: o.durationMs, easing: 'ease-in-out' }, why: null };
  }
  if (kind === 'pan' || kind === 'bop') {
    if (zoom < ROOM_TO_MOVE_ZOOM - 0.01 && l.max < ROOM_TO_MOVE_ZOOM - 0.01) return { move: null, why: `A ${kind} needs ${ROOM_TO_MOVE_ZOOM}x, and this lens stops at ${l.max.toFixed(1)}x.` };
    if (kind === 'pan') {
      const size = PAN_SIZES.find((s) => s.key === o.size) || PAN_SIZES[1];
      return { move: { type: 'pan', direction: o.direction, degree: size.degree, durationMs: o.durationMs, prepare: true }, why: null };
    }
    const preset = BOP_PRESETS.find((p) => p.key === o.preset) || BOP_PRESETS[1];
    const bpm = Math.round(clamp(Number(o.bpm) || 120, BOP_BPM.min, BOP_BPM.max));
    return { move: { type: 'bop', direction: o.direction, bpm, strength: preset.strength, durationMs: o.durationMs, prepare: true }, why: null };
  }
  if (kind === 'dolly') {
    const range = dollyRange(l);
    if (!range.ok) return { move: null, why: range.reason };
    return { move: { type: 'dolly', direction: o.direction === 'out' ? 'out' : 'in', durationMs: o.durationMs, leadMs: DOLLY_LEAD_MS }, why: null };
  }
  return { move: null, why: null };
}

/** One line saying what a press will do, for under the button. */
export function techniqueLine(kind, options = {}, { limits = null, zoom = 1 } = {}) {
  const o = { ...(TECHNIQUE_DEFAULTS[kind] || {}), ...options };
  const { move, why } = techniqueMove(kind, options, { limits, zoom });
  if (!move) return why || '';
  const first = zoom < ROOM_TO_MOVE_ZOOM - 0.01 ? ` The camera moves in to ${ROOM_TO_MOVE_ZOOM}x first, so there is room to move.` : '';
  if (kind === 'zoom') return `${move.to > zoom ? 'Push in' : 'Pull out'} from ${zoom.toFixed(1)}x to ${move.to.toFixed(1)}x over ${seconds(move.durationMs)}.`;
  if (kind === 'pan') return `Pan ${move.direction} over ${seconds(move.durationMs)}.${first}`;
  if (kind === 'bop') return `${(BOP_PRESETS.find((p) => p.key === o.preset) || BOP_PRESETS[1]).label} bop at ${move.bpm} beats a minute for ${seconds(move.durationMs)}.${first}`;
  const range = dollyRange(limits);
  const way = DOLLY_WAYS.find((w) => w.key === move.direction);
  return `The phone counts down from ${Math.round(DOLLY_LEAD_MS / 1000)}, then the lens goes ${move.direction === 'in' ? `${range.wide.toFixed(1)}x to ${range.tight.toFixed(1)}x` : `${range.tight.toFixed(1)}x to ${range.wide.toFixed(1)}x`} over ${seconds(move.durationMs)} while whoever holds it ${way.walks}.`;
}

/**
 * What the phone shows whoever is holding it during a dolly: a count,
 * then the instruction to walk. `phase` is 'count' (with the seconds
 * left) or 'go'; anything else clears the line.
 */
export function dollyCue(move, phase, count = 0) {
  const way = DOLLY_WAYS.find((w) => w.key === move?.direction);
  if (!way) return null;
  if (phase === 'count') return `Dolly in ${Math.max(1, Math.round(count))}. Get ready to ${way.walk}.`;
  if (phase === 'go') return `${way.walk.charAt(0).toUpperCase()}${way.walk.slice(1)} now, steadily, for ${seconds(move.durationMs)}.`;
  return null;
}

// ── A TECHNIQUE SAVED IN A CUE ──────────────────────────────────
// Korey, 14 Dec 2026: "is the techniques included in the cue sheet
// too?" They were not: a cue was a cut to a camera and nothing else.
// Agreed long before: "any saved cue calls the exact settings made for
// that cue" (12 Oct), the bop is set "when setting a cue, choosing the
// direction and how many seconds it runs" (21 Oct), and cues include
// "all the shots and the colour grade type" (1 Dec).
//
// What is saved is what the artist CHOSE (a medium close-up; a hard bop
// side to side at 96 for 8 seconds), not the lens commands. The lens
// commands depend on the camera that is there on the night, its zoom
// range and where it is zoomed at that moment, so they are worked out
// when the cue fires (techniqueChange), by the same arithmetic the
// controller's buttons use.

/** What a cue can carry besides its cut. 'size' is a shot size; the rest are the moves. */
export const CUE_TECHNIQUE_KINDS = Object.freeze(['size', 'zoom', 'pan', 'bop', 'dolly']);
/** The zooms a cue's push in or pull out can be set to. The lens on the night holds it inside its own range. */
export const CUE_ZOOM_STEPS = Object.freeze([1, 1.2, 1.5, 2, 2.5, 3]);

const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback);
const lengthIn = (list, v, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.round(clamp(n, 500, 15000)) : fallback; };

/**
 * A technique as a cue holds it, made safe: a known kind with known
 * options and nothing else. Null for anything that is not one, so a
 * cue with a broken technique is still a good cut.
 */
export function cleanTechnique(input) {
  if (!input || typeof input !== 'object' || !CUE_TECHNIQUE_KINDS.includes(input.kind)) return null;
  const d = TECHNIQUE_DEFAULTS;
  if (input.kind === 'size') {
    const size = SHOT_SIZES.find((s) => s.key === input.size);
    return size ? { kind: 'size', size: size.key } : null;
  }
  if (input.kind === 'zoom') {
    const to = Number(input.to);
    if (!Number.isFinite(to) || to < 1 || to > 10) return null;
    return { kind: 'zoom', to: round1(to), durationMs: lengthIn(ZOOM_LENGTHS_MS, input.durationMs, d.zoom.durationMs) };
  }
  if (input.kind === 'pan') {
    return {
      kind: 'pan', direction: oneOf(PAN_WAYS.map((w) => w.key), input.direction, d.pan.direction),
      size: oneOf(PAN_SIZES.map((z) => z.key), input.size, d.pan.size), durationMs: lengthIn(PAN_LENGTHS_MS, input.durationMs, d.pan.durationMs),
    };
  }
  if (input.kind === 'bop') {
    return {
      kind: 'bop', preset: oneOf(BOP_PRESETS.map((x) => x.key), input.preset, d.bop.preset),
      direction: oneOf(BOP_WAYS.map((w) => w.key), input.direction, d.bop.direction),
      bpm: Math.round(clamp(Number(input.bpm) || d.bop.bpm, BOP_BPM.min, BOP_BPM.max)), durationMs: lengthIn(BOP_LENGTHS_MS, input.durationMs, d.bop.durationMs),
    };
  }
  return { kind: 'dolly', direction: input.direction === 'out' ? 'out' : 'in', durationMs: lengthIn(DOLLY_LENGTHS_MS, input.durationMs, d.dolly.durationMs) };
}

/** A technique of this kind with the options the controller starts with: what a cue gets when the kind is first chosen. */
export function newTechnique(kind) {
  if (kind === 'size') return { kind: 'size', size: 'medium' };
  if (kind === 'zoom') return { kind: 'zoom', to: 1.5, durationMs: TECHNIQUE_DEFAULTS.zoom.durationMs };
  return cleanTechnique({ kind, ...(TECHNIQUE_DEFAULTS[kind] || {}) });
}

/**
 * A cue's technique → what the camera is asked for when the cue fires:
 * { change: { zoom } | { move }, why }. `change` is null when this
 * camera cannot do it now, with the reason. The same check and the
 * same arithmetic as a press on the controller (techniqueMove).
 */
export function techniqueChange(technique, { limits = null, zoom = 1 } = {}) {
  const t = cleanTechnique(technique);
  if (!t) return { change: null, why: 'That is not a technique.' };
  const l = okLimits(limits);
  if (t.kind === 'size') {
    const size = shotSizes(l, zoom).find((s) => s.key === t.size);
    if (!size.reachable) return { change: null, why: `This lens stops at ${l.max.toFixed(1)}x, short of ${size.label.toLowerCase()}.` };
    if (size.on) return { change: null, why: 'The camera is already there.' };
    return { change: { zoom: size.zoom }, why: null };
  }
  const { kind, ...options } = t;
  const { move, why } = techniqueMove(kind, options, { limits: l, zoom });
  return move ? { change: { move }, why: null } : { change: null, why };
}

/** A cue's technique in a few words, for the list of cues: "Medium close-up", "Hard bop, 96, 8 s". */
export function techniqueLabel(technique) {
  const t = cleanTechnique(technique);
  if (!t) return '';
  if (t.kind === 'size') return SHOT_SIZES.find((s) => s.key === t.size).label;
  if (t.kind === 'zoom') return `Zoom to ${t.to.toFixed(1)}x, ${seconds(t.durationMs)}`;
  if (t.kind === 'pan') return `Pan ${t.direction}, ${PAN_SIZES.find((z) => z.key === t.size).label.toLowerCase()}, ${seconds(t.durationMs)}`;
  if (t.kind === 'bop') return `${BOP_PRESETS.find((x) => x.key === t.preset).label} bop, ${BOP_WAYS.find((w) => w.key === t.direction).label.toLowerCase()}, ${t.bpm}, ${seconds(t.durationMs)}`;
  return `Dolly, ${DOLLY_WAYS.find((w) => w.key === t.direction).label.toLowerCase()}, ${seconds(t.durationMs)}`;
}

/** The kinds as the cue editor lists them. */
export const CUE_TECHNIQUE_TABS = Object.freeze([
  { key: 'size', label: 'Shot size' }, { key: 'zoom', label: 'Zoom' }, { key: 'pan', label: 'Pan' }, { key: 'bop', label: 'Bop' }, { key: 'dolly', label: 'Dolly' },
]);
