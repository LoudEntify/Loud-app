// lib/director/decisionLog.js — what is written down about each
// decision in a show, so the director can one day be trained on them.
//
// Korey, 19 Dec 2026: "as the app stands and with the data we can
// collect now can we get enough flywheel to train our AI? including
// training an audio aware model?"
//
// The answer was no, and the reason was here. The pilot app wrote every
// cut to `shot_commands` (3,061 decisions over five weeks, 447 of them
// made by a person). The redesign made the programme one fact per show
// (lib/program.js), which is right for the show and loses the record:
// each cut overwrites the last, and nothing says who cut, to which
// camera, when, or what else they could have chosen. The store for
// exactly this was designed and created on 12 Oct
// (docs/DIRECTOR_DATA_SPEC.md stream B5, table `director_decisions`),
// and only the October test screens ever wrote to it.
//
// This file turns a change of the programme, or a move asked of a
// camera, into one row for that table. It is the arithmetic only. The
// writing is lib/director/decisionStore.js.
//
// What a row has to answer for training:
//   WHO     a person live, a person's cue sheet, or the rules director.
//           Only the first two are labels. A model trained on the rules
//           director's own cuts learns the rules.
//   WHAT    the cut (from, to), and anything changed with it: mode,
//           look, transition; or the move (zoom, pan, bop, dolly).
//   WHEN    the moment, and how long the shot before it was held. The
//           seconds a person chose NOT to cut are labels too, and they
//           are recovered from these times.
//   AMONG   the cameras that were there to choose from, and how the
//           artist had the direction set (pace, moves allowed).
//
// Not here, by the standing rule in the spec ("Not collected, ever"):
// viewer identity, chat text, raw audio, face data.
//
// Pure. Tested in tests/decision-log.test.mjs.

/**
 * Rows written by the app proper. The October spike wrote version 1.
 * Version 3 (20 Dec 2026): a row is only ever written inside a
 * performance, and carries its number as `perf`.
 */
export const DECISION_SCHEMA = 3;

/**
 * Who made it, in the three kinds training cares about.
 *   human-live   a person cutting as it happens (the artist, or whoever
 *                is at the controller)
 *   human-cue    a person's cue sheet, placed beforehand
 *   rules        the rules director on Auto
 */
export function labelFor(by) {
  if (by === 'cue') return 'human-cue';
  if (by === 'director') return 'rules';
  return 'human-live';
}

/**
 * The table's `source` column (director | artist | main-device | rule |
 * spike). The rules director is 'rule': 'director' is kept for the
 * learned director, so its cuts can be told from the rules' when there
 * is one. A cue sheet is the artist's own decision.
 */
export const sourceFor = (by) => (by === 'director' ? 'rule' : 'artist');

const roles = (cameras) => [...new Set((Array.isArray(cameras) ? cameras : []).filter((r) => typeof r === 'string' && r))].sort();

/** The direction settings that shaped the decision, without the rest of the settings row. */
export function contextOf({ cameras = [], settings = null, show = null } = {}) {
  const s = settings || {};
  return {
    cameras: roles(cameras),
    pace: typeof s.pace === 'string' ? s.pace : null,
    techniques: s.techniques && typeof s.techniques === 'object' ? { zoom: Boolean(s.techniques.zoom), pan: Boolean(s.techniques.pan), bop: Boolean(s.techniques.bop) } : null,
    performance_mode: show?.performance_mode || 'solo',
    versus_view: show?.versus_view || null,
    orientation: show?.orientation || null,
  };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * A change of the programme → the payload of one decision row, or null
 * when nothing a director would call a decision changed.
 *
 * `before` and `after` are the programme either side of the change
 * (lib/program.js). `startedAtMs` is when the show started, so every
 * decision also carries its place in the show, which is what joins it
 * to the reactions and to the recording.
 */
export function programmeDecision({ before, after, by, context = null, audio = null, startedAtMs = null, now = Date.now() } = {}) {
  if (!after) return null;
  const b = before || {};
  const changed = [];
  if (b.cut !== after.cut) changed.push('cut');
  if (b.mode !== after.mode) changed.push('mode');
  if (!same(b.looks, after.looks)) changed.push('look');
  if (!same(b.transition, after.transition)) changed.push('transition');
  if (!changed.length) return null;
  const cutAt = Number.isFinite(b.at) && b.at > 0 ? b.at : null;
  const payload = {
    type: 'programme',
    by: by || after.by || null,
    label: labelFor(by || after.by),
    changed,
    cut: changed.includes('cut') ? { from: b.cut ?? null, to: after.cut } : null,
    on_air: after.cut,
    mode: { from: b.mode ?? null, to: after.mode },
    seq: after.seq ?? null,
    cut_seq: after.cutSeq ?? null,
    perf: after.perf?.on ? after.perf.n : null,
    // How long the shot that was left had been on air. Only for a cut.
    held_ms: changed.includes('cut') && cutAt ? Math.max(0, Math.round(now - cutAt)) : null,
    offset_ms: Number.isFinite(startedAtMs) && startedAtMs > 0 ? Math.max(0, Math.round(now - startedAtMs)) : null,
    transition: after.transition || null,
    looks: changed.includes('look') ? (after.looks || null) : undefined,
    context,
    // The sound at that moment, when the device that performs sent it
    // (lib/audio/soundFacts.js): level, voice, phrase, onsets, energy,
    // and where the backing track was. A decision made on a device that
    // is not the one performing has none here; the half-second series in
    // `director_audio` covers it, joined by `offset_ms`.
    audio: audio || undefined,
  };
  if (payload.audio === undefined) delete payload.audio;
  if (payload.looks === undefined) delete payload.looks;
  return payload;
}

/**
 * A move or a setting asked of one camera → the payload of one decision
 * row. `via` is 'controller' (a press), 'cue' (the track's sheet) or
 * 'director' (the rules director's own move).
 */
export function cameraDecision({ role, change, technique = null, via = 'controller', device = null, audio = null, perf = null, startedAtMs = null, now = Date.now() } = {}) {
  if (!change || typeof change !== 'object') return null;
  const kind = change.move ? change.move.type : change.zoom !== undefined ? 'zoom-set' : change.fps !== undefined ? 'fps' : 'setting';
  // A lens or mirror change is setting up, not directing.
  if (kind === 'setting' || kind === 'fps') return null;
  return {
    type: 'camera',
    by: via,
    label: via === 'director' ? 'rules' : via === 'cue' ? 'human-cue' : 'human-live',
    camera: role === 'wide' ? 'main' : role || null,
    kind,
    move: change.move || null,
    zoom: change.zoom ?? null,
    technique: technique || null,
    perf: Number.isInteger(perf) && perf > 0 ? perf : null,
    // Where the lens was and what it can do, so "pushed in from 1x on a 5x lens" can be told from "from 2x on a 2x lens".
    lens: device ? { zoom: device.zoom ?? null, limits: device.limits || null, facing: device.facing || null, fps: device.fps ?? null } : null,
    offset_ms: Number.isFinite(startedAtMs) && startedAtMs > 0 ? Math.max(0, Math.round(now - startedAtMs)) : null,
    ...(audio ? { audio } : {}),
  };
}
