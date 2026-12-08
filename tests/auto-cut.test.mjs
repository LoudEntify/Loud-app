// tests/auto-cut.test.mjs — the director's cuts on Auto (lib/director/autoCut.js).
//
// Korey, 8 Dec 2026: "see if the automated cuts and manual overrides
// work smoothly."
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextAutoCut, holdFor, awayCameras, mayBeDue, steady, CUE_QUIET_MS, SHORTEST_HOLD_MS, AWAY_SHARE } from '../lib/director/autoCut.js';
import { applyProgramChange, normaliseProgram } from '../lib/program.js';
import { PACE_HOLD_MS, DEFAULT_DIRECTION } from '../lib/direction.js';

const T0 = 1_800_000_000_000;
const auto = (over = {}) => ({ ...normaliseProgram(null), ...over });
const settings = (over = {}) => ({ ...DEFAULT_DIRECTION, ...over, techniques: { ...DEFAULT_DIRECTION.techniques, ...(over.techniques || {}) } });
const ask = (over = {}) => nextAutoCut({ program: auto(), now: T0 + 60_000, startedAt: T0, settings: settings(), cameras: ['close'], seed: 'show-1', ...over });

test('left alone with two cameras, the director cuts away from main once the shot has been held', () => {
  const d = ask();
  assert.equal(d.reason, 'due');
  assert.equal(d.take, 'close');
  const early = ask({ now: T0 + 1000 });
  assert.equal(early.take, null); assert.equal(early.reason, 'holding');
  assert.ok(early.holdMs >= PACE_HOLD_MS.balanced.min && early.holdMs <= PACE_HOLD_MS.balanced.max);
});

test('manual means manual: a person took a camera and the director does nothing until Auto', () => {
  const taken = applyProgramChange(auto(), { take: 'close' }, { by: 'controller', now: T0 }).program;
  assert.equal(taken.mode, 'manual');
  assert.deepEqual(ask({ program: taken, now: T0 + 10 * 60_000 }), { take: null, reason: 'manual', holdMs: null });
  const back = applyProgramChange(taken, { mode: 'auto' }, { by: 'controller', now: T0 + 5000 }).program;
  const d = ask({ program: back, now: T0 + 60_000 });
  assert.equal(d.take, 'main', 'handed back on a close shot, the director comes home first');
});

test('its own cuts keep the show on Auto, and it comes home after each shot away', () => {
  let p = auto(); let now = T0; const seen = [];
  for (let i = 0; i < 400 && seen.length < 8; i += 1) {
    now += 1000;
    const d = nextAutoCut({ program: p, now, startedAt: T0, settings: settings(), cameras: ['side', 'close'], seed: 'show-1' });
    if (d.take) { p = applyProgramChange(p, { take: d.take }, { by: 'director', now }).program; seen.push(d.take); assert.equal(p.mode, 'auto'); assert.equal(p.by, 'director'); }
  }
  assert.deepEqual(seen, ['close', 'main', 'side', 'main', 'close', 'main', 'side', 'main'], 'out to each camera in turn, home in between');
});

test('the artist\'s direction decides: off, no cutting, no close-ups, and the pace', () => {
  assert.equal(ask({ settings: settings({ autoDirector: false }) }).reason, 'off');
  assert.equal(ask({ settings: settings({ techniques: { cut: false } }) }).reason, 'off');
  assert.equal(ask({ settings: settings({ techniques: { closeUp: false } }), cameras: ['close'] }).reason, 'one-camera', 'the only other camera is a close-up, and close-ups are off');
  assert.equal(ask({ settings: settings({ techniques: { closeUp: false } }), cameras: ['close', 'side'] }).take, 'side');
  for (const pace of ['calm', 'balanced', 'lively']) for (let n = 0; n < 40; n += 1) {
    const h = holdFor({ pace, cut: 'main', seed: 'x', cutSeq: n });
    assert.ok(h >= PACE_HOLD_MS[pace].min && h <= PACE_HOLD_MS[pace].max, `${pace} holds main within its range`);
    assert.equal(holdFor({ pace, cut: 'close', seed: 'x', cutSeq: n }), Math.round((PACE_HOLD_MS[pace].min + steady('x', n) * (PACE_HOLD_MS[pace].max - PACE_HOLD_MS[pace].min)) * AWAY_SHARE), 'a shot away is held for less');
  }
  assert.ok(holdFor({ pace: 'lively', seed: 'a', cutSeq: 1 }) < holdFor({ pace: 'calm', seed: 'a', cutSeq: 1 }));
  assert.equal(holdFor({ pace: 'nonsense', seed: 'a', cutSeq: 1 }), holdFor({ pace: 'balanced', seed: 'a', cutSeq: 1 }));
});

test('a cue sheet outranks the director while its cuts are arriving', () => {
  const cued = applyProgramChange(auto(), { take: 'close' }, { by: 'cue', now: T0 }).program;
  assert.equal(cued.mode, 'auto');
  assert.equal(ask({ program: cued, now: T0 + CUE_QUIET_MS - 1 }).reason, 'cue');
  assert.equal(ask({ program: cued, now: T0 + CUE_QUIET_MS + 60_000 }).take, 'main', 'once the sheet has gone quiet the director picks the show up');
});

test('one camera is nothing to cut between; a camera that stopped sending is left for home', () => {
  assert.equal(ask({ cameras: [] }).reason, 'one-camera');
  assert.equal(ask({ cameras: ['broll', 'main', 'nonsense'] }).reason, 'one-camera');
  const away = auto({ cut: 'close', cutSeq: 1, at: T0 });
  assert.equal(ask({ program: away, cameras: [], now: T0 + 60_000 }).take, 'main', 'the close camera went away while on air: back to main');
  assert.deepEqual(awayCameras(['side', 'close', 'main'], settings()), ['close', 'side']);
});

test('every server reaches the same answer: nothing in the decision is random', () => {
  const a = ask({ now: T0 + 7000 }); const b = ask({ now: T0 + 7000 });
  assert.deepEqual(a, b);
  assert.equal(steady('show-1', 3), steady('show-1', 3));
  assert.notEqual(steady('show-1', 3), steady('show-1', 4));
  assert.ok(steady('s', 1) >= 0 && steady('s', 1) < 1);
});

test('the cheap first question: a heartbeat on Manual, or sooner than any pace could cut, looks nothing up', () => {
  assert.equal(mayBeDue(auto({ mode: 'manual' }), T0 + 60_000, T0), false);
  assert.equal(mayBeDue(auto({ at: T0 }), T0 + SHORTEST_HOLD_MS - 1, T0), false);
  assert.equal(mayBeDue(auto({ at: T0 }), T0 + SHORTEST_HOLD_MS, T0), true);
  assert.equal(mayBeDue(auto(), T0 + 60_000, T0), true, 'no cut yet: held from the start of the show');
  assert.equal(mayBeDue(null, T0, T0), false);
});

test('the heartbeat makes the cut once: only on Auto, only when due, and only if nobody changed the programme meanwhile', () => {
  const tick = readFileSync(new URL('../app/api/artist/shows/[id]/tick/route.js', import.meta.url), 'utf8');
  assert.match(tick, /mayBeDue\(program, Date\.now\(\), startedMs\)/, 'nothing is read unless a cut could be due');
  assert.match(tick, /nextAutoCut\(\{/);
  assert.match(tick, /applyProgramChange\(program, \{ take: decision\.take \}, \{ by: 'director' \}\)/);
  assert.match(tick, /\.eq\('program->>seq', String\(program\.seq\)\)|\.is\('program', null\)/, 'written only over the programme it was decided from');
  assert.match(tick, /catch \{[^}]*\}/, 'a director that fails never fails the heartbeat');
});
