// lib/director/feedback.js — the artist's verdict on a cut.
//
// Korey, 20 Dec 2026: "A thumbs up or down for the artist on each cut."
// Stream B10 of docs/DIRECTOR_DATA_SPEC.md ("the label: was this a good
// decision?"), designed on 12 Oct with a table and no control.
//
// Why it matters for training: from January the cuts in an operated
// show are made by a second person who is not a director, and on Auto
// they are made by the rules. Neither is "right" by being made. The
// artist saying which cuts were good is what turns a record of what
// happened into a record of what should happen.
//
// A verdict is good or bad, with an optional reason from a fixed list
// (no free text, by the spec). It is append-only: changing your mind
// adds a row, and the newest row is the verdict.
//
// Pure. Tested in tests/cut-feedback.test.mjs.
import { labelFor } from './decisionLog.js';

export const VERDICTS = Object.freeze(['good', 'bad']);

/** Why a cut was bad, in the artist's words, against the codes the table allows. */
export const FEEDBACK_REASONS = Object.freeze([
  { code: 'too-early', label: 'Too early' },
  { code: 'too-late', label: 'Too late' },
  { code: 'wrong-camera', label: 'Wrong camera' },
  { code: 'too-tight', label: 'Too tight' },
  { code: 'too-wide', label: 'Too wide' },
  { code: 'too-fast', label: 'Cuts too fast' },
  { code: 'too-slow', label: 'Held too long' },
  { code: 'missed-moment', label: 'Missed a moment' },
  { code: 'other', label: 'Something else' },
]);
const CODES = FEEDBACK_REASONS.map((r) => r.code);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What a screen sent, made safe: { verdict, reason, decisionId | cutSeq }.
 * A cut is named by its decision id (the review after the show has it)
 * or by its number in the show (`cutSeq`, which every screen knows for
 * the cut on air). Null when it is not a verdict on a cut.
 */
export function cleanFeedback(input) {
  if (!input || typeof input !== 'object' || !VERDICTS.includes(input.verdict)) return null;
  const decisionId = typeof input.decision_id === 'string' && UUID.test(input.decision_id) ? input.decision_id.toLowerCase() : null;
  const cutSeq = Number.isInteger(input.cut_seq) && input.cut_seq > 0 ? input.cut_seq : null;
  if (!decisionId && cutSeq == null) return null;
  // A reason belongs to "bad". A good cut needs none.
  const reason = input.verdict === 'bad' && CODES.includes(input.reason) ? input.reason : null;
  return { verdict: input.verdict, reason, decisionId, cutSeq: decisionId ? null : cutSeq };
}

const CAMERA = { main: 'Main', close: 'Close', side: 'Side', spare: 'Spare' };
const WHO = { 'human-live': 'By hand', 'human-cue': 'Your cue sheet', rules: 'The director' };

/** 02:14 for a place in the show. */
export function showClock(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The cuts of a show for the artist to look through, oldest first, each
 * with the newest verdict on it. `decisions` are rows of
 * `director_decisions`; `feedback` are rows of `director_feedback`.
 * Only cuts: a change of look or of mode is not something to judge.
 */
export function cutsForReview(decisions = [], feedback = []) {
  const newest = new Map();
  for (const f of [...(feedback || [])].sort((a, b) => String(a.given_at).localeCompare(String(b.given_at)))) newest.set(f.decision_id, f);
  return (decisions || [])
    .filter((d) => d?.payload?.type === 'programme' && d.payload.cut && d.payload.cut.to)
    .sort((a, b) => String(a.decided_at).localeCompare(String(b.decided_at)))
    .map((d) => {
      const p = d.payload; const f = newest.get(d.decision_id) || null;
      const label = p.label || labelFor(p.by);
      return {
        decision_id: d.decision_id,
        cut_seq: p.cut_seq ?? null,
        perf: Number.isInteger(p.perf) ? p.perf : null,
        offset_ms: p.offset_ms ?? null,
        at: showClock(p.offset_ms),
        from: p.cut.from || null, to: p.cut.to,
        line: `${CAMERA[p.cut.from] || 'Start'} to ${CAMERA[p.cut.to] || p.cut.to}`,
        label, who: WHO[label] || 'By hand',
        held_ms: p.held_ms ?? null,
        verdict: f?.verdict || null, reason: f?.reason_code || null,
      };
    });
}

/** How many have a verdict, for the line above the list. */
export function reviewLine(cuts = []) {
  const n = cuts.length; const done = cuts.filter((c) => c.verdict).length;
  if (!n) return 'No cuts were recorded for this show.';
  return `${n} ${n === 1 ? 'cut' : 'cuts'}. You have marked ${done}.`;
}
