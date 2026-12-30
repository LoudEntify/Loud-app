// lib/program.js — what is on air, kept in one place.
//
// Korey, 2 Dec, from a real phone and a laptop: "Manual controls does not
// work on mobile or desktop." and "Changing looks for camera feeds did
// not work."
//
// ── WHAT WAS WRONG ────────────────────────────────────────────
// Which camera is on air lived on the artist's phone. The phone told the
// server every four seconds (the heartbeat), and the server wrote it on
// the show's room for viewers. That holds for exactly one device.
//
//   1. The website's console sends the same heartbeat with no camera in
//      it, every three seconds, and the server read "no camera" as the
//      main camera. With the console open on a laptop and on the phone,
//      the room was told Main, then whatever the phone had cut to, then
//      Main again, for as long as both were open. Nobody could cut.
//   2. A look was saved on the show and drawn only by the recorder.
//      Nothing told a viewer's screen, or the artist's own, that there
//      was one, so choosing a look changed nothing anyone could see.
//   3. A controller who is not the performer had nowhere to say "take
//      the close camera": the only way in was to be the main phone.
//
// ── WHAT IT IS NOW ────────────────────────────────────────────
// The programme: the camera on air, who is choosing (the director or a
// person), the look on each camera, and how one camera gives way to the
// next. It is a fact about the show, so the server keeps it
// (`shows.program`), changes it only when asked by someone allowed to
// (POST /api/artist/shows/:id/program), and writes it on the room, where
// every screen that draws the show reads it: the viewer's, the artist's,
// the controller's. A heartbeat keeps a show alive and no longer says
// what is on air.
//
// This file is the rules only. No I/O, no React, so the routes, the
// phone, the website and the tests all read the same answers.
//
// PRD rows 15, 16, 127, 128, 139. S&I: Real-time media.

import { CUT_ROLES } from './liveCuts.js';
import { LOOK_NAMES } from './pipeline/lut.js';
import { TRANSITIONS, TRANSITION_KEYS } from './pipeline/transitions.js';

/** The cameras a look can be set on. B-roll is a clip and keeps its own colour. */
export const LOOK_CAMERAS = Object.freeze(['main', 'side', 'close']);
/** Who can have made a change. A cut by a person leaves Auto; one by the director or a cue does not. */
export const PROGRAM_ACTORS = Object.freeze(['artist', 'controller', 'director', 'cue']);
export const MAX_TRANSITION_MS = 2000;

export const NO_LOOK = Object.freeze({ lut: 'none', strength: 1 });
export const DEFAULT_PROGRAM = Object.freeze({
  cut: 'main',
  mode: 'auto',
  looks: Object.freeze({}),
  transition: Object.freeze({ type: 'cut', durationMs: 0 }),
  seq: 0,
  cutSeq: 0,
  at: 0,
  by: null,
  perf: Object.freeze({ on: false, n: 0, since: 0, until: 0, direction: null }),
});

// ── A PERFORMANCE ───────────────────────────────────────────────
// Korey, 20 Dec 2026: "let us have an active perform button. So we can
// differentiate when an artist performs from when they are talking. So
// the record/data flywheel only fires or takes effect when the perform
// button is tapped and performance starts. And when the performance ends
// the artist can tap end performance to end that performance session.
// This is different from end show. So if an artist is performing 5
// songs, they need to tap in and out of performance 5 times each."
// And: "when artist tap perform they can choose if they want to use a
// saved cue, auto director, or manual director."
//
// A show is the whole broadcast. A performance is one song inside it,
// and it is part of the programme because every screen has to agree on
// it at once: whether one is on, which number it is, when it began and
// ended, and who was asked to cut it.
//
//   cue     the cue sheet saved for the track cuts, and nothing else does
//   auto    the rules director cuts
//   manual  a person cuts
//
// Between performances nobody is asked to cut: the director rests, a cue
// sheet waits, and a person may still take a camera by hand. What is
// written down for training is written only inside a performance
// (app/api/artist/shows/[id]/program, lib/director/decisionStore.js).
export const PERFORM_DIRECTIONS = Object.freeze(['cue', 'auto', 'manual']);

/** The performance part of a programme, made whole. */
export function cleanPerf(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const n = Number.isInteger(p.n) && p.n > 0 ? p.n : 0;
  const on = Boolean(p.on) && n > 0;
  const ms = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return { on, n, since: n ? ms(p.since) : 0, until: on ? 0 : ms(p.until), direction: n ? (PERFORM_DIRECTIONS.includes(p.direction) ? p.direction : 'manual') : null };
}

/**
 * Who is cutting at this moment:
 *   rest  no performance is on: nobody is asked to cut
 *   hand  a person (they chose it for this performance, or they took a
 *         camera during it)
 *   cue   the cue sheet saved for the track
 *   auto  the rules director
 */
export function directing(program) {
  const perf = cleanPerf(program?.perf);
  if (!perf.on) return 'rest';
  if (program?.mode === 'manual' || perf.direction === 'manual') return 'hand';
  return perf.direction;
}

const clamp01 = (v, d = 1) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d);

/** One look, made safe: a known name and a strength from 0 to 1. Null for anything else. */
export function cleanLook(look) {
  if (!look || typeof look !== 'object') return null;
  if (typeof look.lut !== 'string' || !LOOK_NAMES.includes(look.lut)) return null;
  return { lut: look.lut, strength: Math.round(clamp01(look.strength, 1) * 100) / 100 };
}

/** A transition, made safe: a known kind and a length from 0 to two seconds. */
export function cleanTransition(t) {
  const type = t && typeof t.type === 'string' && TRANSITION_KEYS.includes(t.type) ? t.type : 'cut';
  if (type === 'cut') return { type: 'cut', durationMs: 0 };
  const asked = Number(t?.durationMs);
  const durationMs = Number.isFinite(asked) && asked > 0 ? Math.min(MAX_TRANSITION_MS, Math.round(asked)) : TRANSITIONS[type].durationMs;
  return { type, durationMs };
}

/**
 * A stored programme (or nothing, or something half written) made whole.
 * Unknown keys are dropped and bad values fall back, so a screen never
 * has to ask whether a field is there.
 */
export function normaliseProgram(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const looks = {};
  for (const cam of LOOK_CAMERAS) { const l = cleanLook(p.looks?.[cam]); if (l) looks[cam] = l; }
  return {
    cut: CUT_ROLES.includes(p.cut) ? p.cut : DEFAULT_PROGRAM.cut,
    mode: p.mode === 'manual' ? 'manual' : 'auto',
    looks,
    transition: cleanTransition(p.transition),
    seq: Number.isInteger(p.seq) && p.seq >= 0 ? p.seq : 0,
    cutSeq: Number.isInteger(p.cutSeq) && p.cutSeq >= 0 ? p.cutSeq : 0,
    at: Number.isFinite(p.at) && p.at > 0 ? Math.round(p.at) : 0,
    by: PROGRAM_ACTORS.includes(p.by) ? p.by : null,
    perf: cleanPerf(p.perf),
  };
}

/**
 * The look on one camera: its own if it has been given one, otherwise
 * the show's (the one chosen at booking or from the look sheet for the
 * whole show), otherwise none.
 */
export function lookFor(program, camera, showLook = null) {
  const own = cleanLook(program?.looks?.[camera]);
  if (own) return own;
  return cleanLook(showLook) || { ...NO_LOOK };
}

/** Is this look anything at all? `none`, or any look at strength nought, draws the camera as it is. */
export const lookIsOn = (look) => Boolean(look && look.lut && look.lut !== 'none' && Number(look.strength) > 0);

/**
 * One change to the programme.
 *
 * `change` may hold any of:
 *   take        a camera to put on air ('main' | 'side' | 'close' | 'broll')
 *   mode        'auto' hands the cutting back to the director
 *   look        { camera, lut, strength }  camera is one of LOOK_CAMERAS, or 'all'
 *   transition  { type, durationMs }       how the next cuts are made
 *   perform     'start' (with `direction`: 'cue' | 'auto' | 'manual') or 'end'
 *
 * Returns { program, changed, cutChanged, showLook, refused, perform }.
 *   perform    'start' or 'end' when this change began or ended a
 *              performance, otherwise null
 *   refused    a sentence, when nothing in the change could be done
 *   showLook   set when the look was changed for the whole show, so the
 *              caller can keep `shows.look` (what the recorder draws) in step
 *
 * The rules:
 *   1. A camera taken by a person means manual: nobody taps a camera and
 *      expects the director to take it back. Taken by the director or by
 *      a cue, the mode stays as it was.
 *   2. Taking the camera that is already on air changes nothing and is
 *      not an error: two people pressed the same button.
 *   3. Whether a camera is actually sending is not judged here. The
 *      screen that draws the show falls back to the main camera when the
 *      one asked for has gone (lib/player/liveRoomRules.js onAirCamera),
 *      so a cut to a dead camera is never a black screen.
 *   4. Starting a performance that is already on changes only who cuts
 *      it; ending one that is not on changes nothing. Neither is an
 *      error: two people pressed the same button.
 *   5. A performance starts with the cutting in the hands it was given
 *      to, and its first shot is timed from its start. It ends on the
 *      main camera, which is where an artist talking is looked for.
 *   6. Pressing Auto in a performance being cut by hand asks the
 *      director to cut it.
 */
export function applyProgramChange(current, change = {}, { now = Date.now(), by = 'artist' } = {}) {
  const before = normaliseProgram(current);
  const next = { ...before, looks: { ...before.looks }, perf: { ...before.perf } };
  const actor = PROGRAM_ACTORS.includes(by) ? by : 'artist';
  const person = actor === 'artist' || actor === 'controller';
  let changed = false;
  let cutChanged = false;
  let showLook = null;
  const problems = [];
  let perform = null;
  if (change.perform !== undefined) {
    if (change.perform === 'start') {
      if (!PERFORM_DIRECTIONS.includes(change.direction)) problems.push('Choose who cuts this performance: your saved cuts, the director, or you.');
      else {
        if (!next.perf.on) {
          next.perf = { on: true, n: before.perf.n + 1, since: Math.round(now), until: 0, direction: change.direction };
          next.at = Math.round(now);
          perform = 'start'; changed = true;
        } else if (next.perf.direction !== change.direction) { next.perf.direction = change.direction; changed = true; }
        const mode = change.direction === 'manual' ? 'manual' : 'auto';
        if (next.mode !== mode) { next.mode = mode; changed = true; }
      }
    } else if (change.perform === 'end') {
      if (next.perf.on) {
        next.perf = { ...next.perf, on: false, until: Math.round(now) };
        if (next.cut !== 'main') { next.cut = 'main'; next.cutSeq = before.cutSeq + 1; next.at = Math.round(now); cutChanged = true; }
        perform = 'end'; changed = true;
      }
    } else problems.push('A performance is started or ended.');
  }

  if (change.take !== undefined) {
    if (!CUT_ROLES.includes(change.take)) problems.push('That is not a camera.');
    else {
      if (next.cut !== change.take) { next.cut = change.take; next.cutSeq = before.cutSeq + 1; next.at = Math.round(now); changed = true; cutChanged = true; }
      if (person && next.mode !== 'manual') { next.mode = 'manual'; changed = true; }
    }
  }

  if (change.mode !== undefined) {
    if (change.mode !== 'auto' && change.mode !== 'manual') problems.push('The director is either Auto or Manual.');
    else {
      if (next.mode !== change.mode) { next.mode = change.mode; changed = true; }
      if (change.mode === 'auto' && next.perf.on && next.perf.direction === 'manual') { next.perf.direction = 'auto'; changed = true; }
    }
  }

  if (change.look !== undefined) {
    const look = cleanLook(change.look);
    const camera = change.look?.camera;
    if (!look) problems.push('That is not a look.');
    else if (camera === 'all' || camera === undefined || camera === null) {
      // One look for the whole show: every camera's own look is cleared
      // so there is one answer to "what does the show look like".
      if (Object.keys(next.looks).length) { next.looks = {}; changed = true; }
      showLook = look;
      changed = true;
    } else if (!LOOK_CAMERAS.includes(camera)) problems.push('That camera cannot be given a look.');
    else {
      const had = next.looks[camera];
      if (!had || had.lut !== look.lut || had.strength !== look.strength) { next.looks[camera] = look; changed = true; }
    }
  }

  if (change.transition !== undefined) {
    if (!change.transition || typeof change.transition.type !== 'string' || !TRANSITION_KEYS.includes(change.transition.type)) problems.push('That is not a transition.');
    else {
      const t = cleanTransition(change.transition);
      if (t.type !== next.transition.type || t.durationMs !== next.transition.durationMs) { next.transition = t; changed = true; }
    }
  }

  if (!changed) return { program: before, changed: false, cutChanged: false, showLook: null, refused: problems[0] || null, perform: null };
  next.seq = before.seq + 1;
  next.by = actor;
  return { program: next, changed: true, cutChanged, showLook, refused: null, perform };
}

/**
 * What the room is told: the programme, cut down to what a screen that
 * draws the show needs. LiveKit hands a changed note to everyone in the
 * room at once. `cut` and `versusView` keep the names they have had
 * since 1 December, so an app from before this still follows the cuts.
 */
export function programNote(program, { versusView = null, showLook = null, stageSound = null } = {}) {
  const p = normaliseProgram(program);
  const note = { cut: p.cut, versusView: versusView || null, mode: p.mode, seq: p.seq, cutSeq: p.cutSeq, at: p.at };
  const look = cleanLook(showLook);
  if (lookIsOn(look)) note.look = look;
  if (Object.keys(p.looks).length) note.looks = p.looks;
  if (p.transition.type !== 'cut') note.transition = p.transition;
  if (p.perf.n) note.perf = p.perf;
  // A group show whose host has opened everybody's sound during a
  // performance (lib/pipeline/groupShow.js). Absent means the performer only.
  if (stageSound === 'everyone') note.stageSound = 'everyone';
  return JSON.stringify(note);
}

/**
 * The room's note, read back. Anything unreadable is the plain answer:
 * the main camera, cut to, with no look. Returns
 * { cut, versusView, mode, looks, look, transition, seq, cutSeq, at }.
 */
export function readProgramNote(metadata) {
  let m = null;
  try { m = typeof metadata === 'string' && metadata ? JSON.parse(metadata) : metadata; } catch { m = null; }
  const p = normaliseProgram(m);
  return {
    cut: p.cut,
    versusView: m && typeof m.versusView === 'string' && m.versusView ? m.versusView : null,
    mode: p.mode,
    looks: p.looks,
    look: cleanLook(m?.look),
    transition: p.transition,
    seq: p.seq,
    cutSeq: p.cutSeq,
    at: p.at,
    perf: p.perf,
    stageSound: m?.stageSound === 'everyone' ? 'everyone' : 'performer',
  };
}

/**
 * Which of two readings of the programme is the newer. A screen hears
 * about a change three ways (its own tap, the room's note, the
 * heartbeat's answer) and they do not arrive in order.
 */
export function newerProgram(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return (Number(b.seq) || 0) >= (Number(a.seq) || 0) ? b : a;
}
