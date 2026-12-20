// lib/director/autoCut.js — the director's cuts, when the director is on Auto.
//
// Korey, 8 Dec 2026: "I want to run a detailed test of a 5 to 10 minute
// show and see if the automated cuts and manual overrides work smoothly."
//
// ── WHAT WAS MISSING ──────────────────────────────────────────
// Since 2 December what is on air has been the server's to keep
// (lib/program.js). "Auto" in that build meant one thing: when a backing
// track with a cue sheet was playing, the phone followed the sheet. With
// no cue sheet, Auto cut nothing. Every screen said "The director is
// cutting" and the picture stayed on the main camera until a person took
// another. The pilot's rules director (lib/autoDirector.js) was never
// carried over: it sends shot commands to every viewer's screen, which
// is the design 2 December replaced.
//
// ── WHAT THIS IS ──────────────────────────────────────────────
// The decision the director makes when left alone: is it time to cut,
// and to which camera. It is made on the server, on a show's heartbeat
// (app/api/artist/shows/[id]/tick), for one reason: there is one
// programme per show, so there must be one director per show. A director
// in each open screen would be two directors the moment a phone and a
// laptop were both open, cutting against each other. The heartbeat
// already arrives every few seconds from whichever devices are open; the
// server makes the cut once and writes it only if nobody else has
// changed the programme in the meantime.
//
// THE RULES
//   0. Only inside a performance it was asked to cut (lib/program.js
//      `directing`). Korey, 20 Dec: "when artist tap perform they can
//      choose if they want to use a saved cue, auto director, or manual
//      director." Between performances it rests.
//   1. Manual means manual. A person took a camera: the director does
//      nothing until Auto is pressed (lib/program.js rule 1).
//   2. The artist's saved direction decides whether it cuts at all
//      (autoDirector, and the "Cut between cameras" move), how long it
//      holds a shot (pace), and whether it may go close.
//   3. A cue sheet outranks it. While cuts are arriving from a cue sheet
//      the director leaves the picture to the sheet.
//   4. One camera is nothing to cut between.
//   5. The main camera is home. From main it goes out to another camera;
//      from any other camera it comes back to main. The shot away is
//      held for less time than the shot at home, as a close-up tires
//      sooner than a wide.
//   6. The hold is not random per request. It is worked out from the
//      show and the number of cuts so far, so every server process that
//      handles a heartbeat for this show reaches the same answer.
//
// Pure: no I/O, no clock of its own. Tested in tests/auto-cut.test.mjs.
import { PACE_HOLD_MS, normaliseDirection } from '../direction.js';
import { directing } from '../program.js';

/** While a cue sheet's cuts are this recent, the sheet is in charge. */
export const CUE_QUIET_MS = 30 * 1000;
/** A shot away from the main camera is held for this share of the pace's hold. */
export const AWAY_SHARE = 0.7;
/** No pace holds a shot for less than this, so a heartbeat sooner than it need not look anything up. */
export const SHORTEST_HOLD_MS = Math.round(Math.min(...Object.values(PACE_HOLD_MS).map((r) => r.min)) * AWAY_SHARE);
/** The cameras the director goes out to, in the order it tries them. */
export const AWAY_ORDER = Object.freeze(['close', 'side']);

/** A number from 0 to 1 that is the same for the same show and cut number, on any machine. */
export function steady(seed, n) {
  let h = 2166136261;
  const s = `${seed}:${n}`;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

/** How long the shot now on air is held, in ms. */
export function holdFor({ pace = 'balanced', cut = 'main', seed = '', cutSeq = 0 } = {}) {
  const range = PACE_HOLD_MS[pace] || PACE_HOLD_MS.balanced;
  const ms = range.min + steady(seed, cutSeq) * (range.max - range.min);
  return Math.round(cut === 'main' ? ms : ms * AWAY_SHARE);
}

/** The cameras the director may go out to, from the ones sending and the artist's moves. */
export function awayCameras(cameras = [], settings = null) {
  const s = normaliseDirection(settings);
  return AWAY_ORDER.filter((role) => cameras.includes(role) && (role !== 'close' || s.techniques.closeUp));
}

/** Cheap first question, before anything is read: could a cut possibly be due? */
export function mayBeDue(program, now, startedAt = 0) {
  if (!program || directing(program) !== 'auto') return false;
  const since = now - (program.at || startedAt || now);
  return since >= SHORTEST_HOLD_MS;
}

/**
 * The director's decision.
 *
 * @param program    the programme (lib/program.js normaliseProgram)
 * @param now        ms
 * @param startedAt  when the show started, ms: the first shot is held from here
 * @param settings   the artist's direction settings (lib/direction.js)
 * @param cameras    the cameras sending besides main: any of 'side', 'close'
 * @param seed       the show id
 * @returns { take, reason, holdMs }  take is a camera or null
 *   reason: resting | manual | off | cue | one-camera | holding | due
 */
export function nextAutoCut({ program, now, startedAt = 0, settings = null, cameras = [], seed = '' } = {}) {
  // Rule 0 (20 Dec): the director cuts a performance it was asked to
  // cut, and nothing else. Between performances it rests; a performance
  // given to the cue sheet is the sheet's alone.
  const who = directing(program);
  if (who === 'rest') return { take: null, reason: 'resting', holdMs: null };
  if (who === 'cue') return { take: null, reason: 'cue', holdMs: null };
  if (who !== 'auto') return { take: null, reason: 'manual', holdMs: null };
  const s = normaliseDirection(settings);
  // Asked for by name for this performance, it cuts: the saved "director
  // on or off" setting no longer decides. Its "Cut between cameras" move
  // still does: that is what the director may do, not whether it is asked.
  if (!s.techniques.cut) return { take: null, reason: 'off', holdMs: null };
  if (program.by === 'cue' && program.at && now - program.at < CUE_QUIET_MS) return { take: null, reason: 'cue', holdMs: null };
  const away = awayCameras(cameras, s);
  const onMain = program.cut === 'main';
  // Away on a camera that has stopped sending, or on a clip: home is always there to go back to.
  if (onMain && !away.length) return { take: null, reason: 'one-camera', holdMs: null };
  const holdMs = holdFor({ pace: s.pace, cut: program.cut, seed, cutSeq: program.cutSeq });
  const since = now - (program.at || startedAt || now);
  if (since < holdMs) return { take: null, reason: 'holding', holdMs };
  if (!onMain) return { take: 'main', reason: 'due', holdMs };
  // Out to the next camera in turn: each trip away is two cuts, so half the count picks whose turn it is.
  return { take: away[Math.floor(program.cutSeq / 2) % away.length], reason: 'due', holdMs };
}
