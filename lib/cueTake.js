// lib/cueTake.js — cueing the cuts for a backing track, on the phone.
//
// Korey, 1 Dec, point 7: "On step 4 of kit check where there is Track
// and headphone, there should be an option with a path that leads to
// cueing the cuts and saving them for the audio track."
//
// A cue is "at this moment in the track, cut to this camera". The artist
// plays the track and taps a camera when they want it; the taps are
// saved as the track's cue sheet, and in the show the director follows
// them while that track plays.
//
// Nothing new is invented for what a cue IS. The shape, the camera
// roles and the shot keys are the cue sheet's own (lib/cueSheetValidation.js,
// lib/shotTypes.js, lib/liveCuts.js), so a sheet made here is the same
// kind of sheet the website's editor makes and is saved through the
// same route. The shot grammar is not touched: a camera resolves to the
// shot it always has (`shotKeyFor`).
//
// Nothing here but numbers and lists, so it runs in Node.
import { CUTS, shotKeyFor } from './liveCuts.js';
import { validateCueSheet } from './cueSheetValidation.js';
import { cleanTechnique, techniqueLabel } from './techniques.js';
import { LOOK_RECIPES, LOOK_NAMES } from './pipeline/lut.js';

/** The cameras a cue can name on the phone: the artist's own. A clip from the library is cued on the website for now. */
export const CUE_CAMERAS = Object.freeze(CUTS.filter((c) => c.role !== 'broll').map((c) => ({ role: c.role, label: c.label })));
export const CUE_ROLES = CUE_CAMERAS.map((c) => c.role);
/** Cues closer together than this are one cue: a second tap in the same moment replaces the first. */
export const SAME_MOMENT_MS = 300;
/** More than this on one track is a mistake, not a plan. */
export const MAX_CUES = 200;
export const SHEET_NAME = 'Default';

const labelOf = (role) => CUE_CAMERAS.find((c) => c.role === role)?.label || role;

/** 0:42.5 — a cue is finer than a second. */
export function cueClock(ms) {
  const n = Math.max(0, Math.round((Number(ms) || 0) / 100) * 100);
  const m = Math.floor(n / 60000);
  const s = Math.floor((n % 60000) / 1000);
  const tenth = Math.floor((n % 1000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${tenth}`;
}

/**
 * Where the MUSIC is, given where the playhead is.
 *
 * With Bluetooth earphones the artist hears the track late, so the
 * mixer sends it to viewers that much behind the playhead to keep it
 * under the voice (lib/audio/tracks.js followStep: `est - delaySamples`).
 * What the artist hears and what viewers hear is therefore the track at
 * "playhead less the delay", and that is the time a cue is written in
 * and followed in. With wired earphones the delay is nothing and the
 * two are the same.
 *
 * Writing cues in the music's time, not the playhead's, is what lets a
 * sheet cued on wired earphones land on the beat in a show played on
 * Bluetooth ones, and the other way round.
 */
export const musicMs = (playheadAtMs, delayMs = 0) => Math.max(0, (Number(playheadAtMs) || 0) - Math.max(0, Number(delayMs) || 0));

/** One cue: cut to this camera at this moment. Null if the camera is not one a cue can name. */
export function cueFor(role, positionMs) {
  if (!CUE_ROLES.includes(role)) return null;
  const at = Math.max(0, Math.round((Number(positionMs) || 0) / 100) * 100);
  return { timestamp_ms: at, shot_type: shotKeyFor(role), slot_role: role };
}

const byTime = (a, b) => a.timestamp_ms - b.timestamp_ms;

/**
 * Add a cue to a sheet. In time order. A tap within the same moment as
 * an existing cue replaces it (the artist changed their mind, or
 * tapped twice). Returns { cues, added, line }.
 */
export function addCue(cues, cue) {
  const list = Array.isArray(cues) ? cues : [];
  if (!cue) return { cues: list, added: false, line: 'That is not a camera.' };
  const kept = list.filter((c) => Math.abs(c.timestamp_ms - cue.timestamp_ms) >= SAME_MOMENT_MS);
  if (kept.length >= MAX_CUES) return { cues: list, added: false, line: `A track can hold ${MAX_CUES} cuts. Remove one to add another.` };
  const next = [...kept, cue].sort(byTime);
  return { cues: next, added: true, line: `${labelOf(cue.slot_role)} at ${cueClock(cue.timestamp_ms)}` };
}

/** Take one cue out, by where it is in the list. */
export function removeCue(cues, index) {
  const list = Array.isArray(cues) ? cues : [];
  return list.filter((_, i) => i !== index);
}

/** "Close at 0:42.5" */
export const cueLine = (cue) => `${labelOf(cue?.slot_role)} at ${cueClock(cue?.timestamp_ms)}`;

/** "No cuts yet" / "1 cut" / "5 cuts" */
export const cueCountLine = (cues) => {
  const n = Array.isArray(cues) ? cues.length : 0;
  return n === 0 ? 'No cuts yet' : n === 1 ? '1 cut' : `${n} cuts`;
};

/**
 * Where the track is in its sheet: the index of the cue in force at
 * this moment (the last one at or before the playhead), or -1 before
 * the first.
 */
export function cueIndexAt(cues, positionMs) {
  const list = Array.isArray(cues) ? cues : [];
  const at = Number(positionMs) || 0;
  let found = -1;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].timestamp_ms <= at) found = i; else break;
  }
  return found;
}

/**
 * In the show: should the director take a cut now?
 *
 * The rules, in order:
 *   1. Only while the track is playing. A paused or finished track
 *      moves nothing.
 *   2. Only in Auto. An artist who has taken a camera by hand keeps it
 *      until they hand back (lib/liveCuts.js rule 2).
 *   3. Each cue is taken once, when the playhead reaches it. `last` is
 *      the index already taken, so a camera the artist would get from a
 *      cue is not taken again every quarter second.
 *   4. A seek backwards starts again from the cue in force there.
 *
 *   5. The cue's technique and look go with its cut (14 Dec). `cue` is
 *      the whole cue when one is taken. A jump of more than one cue (a
 *      seek forward) takes the cue in force and none of the ones jumped
 *      over: their moves belonged to moments that were skipped.
 *
 * @returns { take: role|null, cue: object|null, index } — `index` is what to remember as `last`.
 */
export function cueToTake({ cues, positionMs, playing, mode = 'auto', last = -1 } = {}) {
  if (!playing) return { take: null, cue: null, index: last };
  const index = cueIndexAt(cues, positionMs);
  if (index === last) return { take: null, cue: null, index };
  if (index < 0) return { take: null, cue: null, index };
  if (mode !== 'auto') return { take: null, cue: null, index: last };
  const role = cues[index]?.slot_role;
  const ok = CUE_ROLES.includes(role);
  return { take: ok ? role : null, cue: ok ? cues[index] : null, index };
}

/**
 * What following one cue asks of the programme: the cut, and the look
 * on that camera if the cue has one. One request, so the camera never
 * shows for a moment in the old colour.
 */
export function cueProgramChange(cue) {
  if (!cue || !CUE_ROLES.includes(cue.slot_role)) return null;
  return { take: cue.slot_role, ...(cue.look && LOOK_NAMES.includes(cue.look) ? { look: { camera: cue.slot_role, lut: cue.look, strength: 1 } } : {}) };
}

/**
 * A saved sheet, split for the phone.
 *
 * `cues` are the ones the phone's editor makes and can change: a cut to
 * one of the artist's cameras. `kept` are anything else a sheet made on
 * the website may hold (a library clip, a moving shot). The phone does
 * not show or change those, and it must not lose them: they are handed
 * back untouched when the sheet is saved (`sheetBody`).
 */
export function cuesFromSheet(sheet) {
  const { cues } = validateCueSheet(Array.isArray(sheet?.cues) ? sheet.cues : []);
  const plain = (c) => CUE_ROLES.includes(c.slot_role) && !c.motion && !c.clip_id;
  return {
    // A technique and a look are the phone's to show and change (14 Dec).
    cues: cues.filter(plain).map((c) => ({ timestamp_ms: c.timestamp_ms, shot_type: c.shot_type, slot_role: c.slot_role, ...(c.technique ? { technique: c.technique } : {}), ...(c.look ? { look: c.look } : {}) })),
    kept: cues.filter((c) => !plain(c)),
  };
}

/**
 * Every cue of a saved sheet that a show can follow: a cut to one of
 * the artist's cameras, with its technique and its look. For the device
 * that plays the track in a show. Unlike `cuesFromSheet` this keeps a
 * cue the website gave an older moving shot (`motion`): it is still a
 * cut to that camera at that moment, and losing the cut would be worse
 * than losing the move.
 */
export function showCues(sheet) {
  const { cues } = validateCueSheet(Array.isArray(sheet?.cues) ? sheet.cues : []);
  // The website's editor also offers 'wide', which is the Main camera (lib/rig.js).
  const role = (c) => (c.slot_role === 'wide' ? 'main' : c.slot_role);
  return cues.filter((c) => CUE_ROLES.includes(role(c))).map((c) => ({ timestamp_ms: c.timestamp_ms, shot_type: c.shot_type, slot_role: role(c), ...(c.technique ? { technique: c.technique } : {}), ...(c.look ? { look: c.look } : {}) }));
}

/** The looks a cue can wear, with their names. */
// 'none' is a look too (the picture as the camera gives it), which is
// different from a cue that leaves the look alone, so it is named apart.
export const CUE_LOOKS = Object.freeze(LOOK_NAMES.map((key) => ({ key, label: key === 'none' ? 'No grade' : LOOK_RECIPES[key].label })));
const lookLabel = (key) => CUE_LOOKS.find((l) => l.key === key)?.label || null;

/**
 * Change one cue's technique or look, by where it is in the list.
 * `technique: null` or `look: null` takes it off. Anything that is not
 * a technique or a look leaves the cue as it was.
 */
export function editCue(cues, index, { technique, look } = {}) {
  const list = Array.isArray(cues) ? cues : [];
  return list.map((c, i) => {
    if (i !== index) return c;
    const next = { ...c };
    if (technique !== undefined) { const t = cleanTechnique(technique); if (t) next.technique = t; else if (technique === null) delete next.technique; }
    if (look !== undefined) { if (LOOK_NAMES.includes(look)) next.look = look; else if (look === null) delete next.look; }
    return next;
  });
}

/** What a cue does besides cutting, in a few words: "Hard bop, side to side, 96, 8 s · Warm". Empty for a plain cut. */
export function cueExtras(cue) {
  return [techniqueLabel(cue?.technique), cue?.look ? lookLabel(cue.look) : ''].filter(Boolean).join(' · ');
}

/**
 * What is sent to save a sheet (POST /api/cue-sheets). Null when there
 * is no track to file it under or a cue is not a real cue.
 */
export function sheetBody({ trackHash, title, cues, kept = [] } = {}) {
  if (!/^[0-9a-f]{64}$/.test(String(trackHash || ''))) return null;
  const all = [...(Array.isArray(cues) ? cues : []), ...(Array.isArray(kept) ? kept : [])];
  const { cues: clean, errors } = validateCueSheet(all);
  if (errors.length) return null;
  return { track_hash: trackHash, name: SHEET_NAME, track_label: title ? String(title).slice(0, 500) : null, fallback_behaviour: 'hold_last', cues: clean };
}

/** Have the cues changed from what was saved? */
export function cuesDiffer(a, b) {
  const x = Array.isArray(a) ? a : []; const y = Array.isArray(b) ? b : [];
  if (x.length !== y.length) return true;
  const extras = (c) => JSON.stringify([c.technique || null, c.look || null]);
  return x.some((c, i) => c.timestamp_ms !== y[i].timestamp_ms || c.slot_role !== y[i].slot_role || extras(c) !== extras(y[i]));
}
