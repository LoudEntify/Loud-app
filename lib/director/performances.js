// lib/director/performances.js — a performance, as the screens word it
// and as the record keeps it. Pure: no I/O.
//
// Korey, 20 Dec 2026: "let us have an active perform button ... the
// record/data flywheel only fires or takes effect when the perform
// button is tapped and performance starts ... That way there will be
// labelling for performance which we will use to train rather than the
// whole video feed. So when artist tap perform they can choose if they
// want to use a saved cue, auto director, or manual director."
//
// The rules of starting and ending one are the programme's
// (lib/program.js). This file is the words on the button, and the one
// piece of arithmetic the record needs: which of a chunk of sound facts
// fell inside a performance.
import { cleanPerf, directing } from '../program.js';

/** The three answers to "who cuts this performance", in the order they are offered. */
export const PERFORM_CHOICES = Object.freeze([
  Object.freeze({ key: 'cue', label: 'My saved cuts', line: 'The cuts you saved for this track' }),
  Object.freeze({ key: 'auto', label: 'Auto director', line: 'The director cuts for you' }),
  Object.freeze({ key: 'manual', label: 'By hand', line: 'You cut, or whoever is at the controls' }),
]);
export const performChoice = (key) => PERFORM_CHOICES.find((c) => c.key === key) || null;

/** Why "My saved cuts" cannot be chosen, or null when it can. */
export function cueChoiceBlocked({ cues = 0, trackLoaded = false } = {}) {
  if (!trackLoaded) return 'Load a track with saved cuts first.';
  if (!cues) return 'This track has no saved cuts yet.';
  return null;
}

/** Minutes and seconds of a performance so far. */
export function performClock(perf, now = Date.now()) {
  const p = cleanPerf(perf);
  if (!p.on || !p.since) return '0:00';
  const s = Math.max(0, Math.floor((now - p.since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The one line under the button: what is happening and who is cutting.
 * `cameras` is how many cameras are sending.
 */
export function performLine(program, { cameras = 2 } = {}) {
  const perf = cleanPerf(program?.perf);
  const who = directing(program);
  if (who === 'rest') return perf.n ? `Performance ${perf.n} has ended. Nothing is being recorded for the director until the next one.` : 'Tap Perform when a song starts. Talking between songs is not recorded for the director.';
  if (who === 'cue') return 'Your saved cuts are cutting this performance. Take a camera and it hands over to you.';
  if (who === 'auto') return cameras < 2 ? 'The director is cutting this performance. With one camera there is nothing to cut between: add a second.' : 'The director is cutting this performance. Take a camera and it hands over to you.';
  return perf.direction === 'manual' ? 'You are cutting this performance.' : `You are cutting. Press Auto to hand it back to ${perf.direction === 'cue' ? 'your saved cuts' : 'the director'}.`;
}

/**
 * Which bins of a chunk of sound facts fell inside a performance.
 *
 * @param bins     { bin_ms, b: [[level, voice, onsets], ...] }, oldest first
 * @param startMs  when the first bin began (the server's clock)
 * @param windows  [{ n, from, to }]  to may be Infinity for one still on
 * @returns [{ n, startMs, b }]  one run per performance, in order; a bin
 *   belongs to the performance its start falls in, and to none otherwise
 */
export function binsInPerformances(bins, startMs, windows = []) {
  const out = [];
  const step = Number(bins?.bin_ms);
  if (!Array.isArray(bins?.b) || !(step > 0) || !Number.isFinite(startMs)) return out;
  for (const w of [...windows].filter((x) => x && Number.isInteger(x.n) && Number.isFinite(x.from)).sort((a, b) => a.from - b.from)) {
    const to = Number.isFinite(w.to) ? w.to : Infinity;
    const first = Math.max(0, Math.ceil((w.from - startMs) / step));
    const end = to === Infinity ? bins.b.length : Math.min(bins.b.length, Math.ceil((to - startMs) / step));
    if (end > first) out.push({ n: w.n, startMs: startMs + first * step, b: bins.b.slice(first, end) });
  }
  return out;
}
