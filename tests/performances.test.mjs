// A performance inside a show (lib/program.js, lib/director/performances.js).
//
// Korey, 20 Dec 2026: "let us have an active perform button. So we can
// differentiate when an artist performs from when they are talking. So
// the record/data flywheel only fires or takes effect when the perform
// button is tapped and performance starts. And when the performance ends
// the artist can tap end performance to end that performance session.
// This is different from end show. So if an artist is performing 5
// songs, they need to tap in and out of performance 5 times each."
// "So when artist tap perform they can choose if they want to use a
// saved cue, auto director, or manual director."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyProgramChange, normaliseProgram, programNote, readProgramNote, directing, cleanPerf, PERFORM_DIRECTIONS, DEFAULT_PROGRAM } from '../lib/program.js';
import { PERFORM_CHOICES, performChoice, cueChoiceBlocked, performClock, performLine, binsInPerformances } from '../lib/director/performances.js';
import { programmeDecision, cameraDecision, DECISION_SCHEMA } from '../lib/director/decisionLog.js';
import { startPerformance, endPerformance } from '../lib/director/decisionStore.js';
import { cutsForReview } from '../lib/director/feedback.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const T0 = 1_800_000_000_000;
const start = (program, direction, now = T0, by = 'artist') => applyProgramChange(program, { perform: 'start', direction }, { by, now });
const end = (program, now, by = 'artist') => applyProgramChange(program, { perform: 'end' }, { by, now });

test('a show starts with no performance on, and nobody asked to cut', () => {
  const p = normaliseProgram(null);
  assert.deepEqual(p.perf, { on: false, n: 0, since: 0, until: 0, direction: null });
  assert.equal(directing(p), 'rest');
  assert.equal(directing(null), 'rest');
  assert.deepEqual({ ...DEFAULT_PROGRAM.perf }, p.perf);
  assert.deepEqual([...PERFORM_DIRECTIONS], ['cue', 'auto', 'manual']);
});

test('Perform starts one, with the cutting in the hands it was given to', () => {
  const cue = start(null, 'cue');
  assert.deepEqual([cue.changed, cue.perform, cue.refused], [true, 'start', null]);
  assert.deepEqual(cue.program.perf, { on: true, n: 1, since: T0, until: 0, direction: 'cue' });
  assert.deepEqual([cue.program.mode, directing(cue.program), cue.program.at, cue.program.cutSeq], ['auto', 'cue', T0, 0], 'its first shot is timed from its start, and starting is not a cut');
  const auto = start(null, 'auto');
  assert.deepEqual([auto.program.mode, directing(auto.program)], ['auto', 'auto']);
  const hand = start(null, 'manual');
  assert.deepEqual([hand.program.mode, directing(hand.program)], ['manual', 'hand']);
  // Something that is not an answer is refused, and nothing starts.
  for (const bad of [undefined, 'director', 'random', 7]) {
    const r = start(null, bad);
    assert.deepEqual([r.changed, r.perform, r.program.perf.on], [false, null, false]);
    assert.match(r.refused, /who cuts this performance/);
  }
  assert.match(applyProgramChange(null, { perform: 'pause' }).refused, /started or ended/);
});

test('five songs are five performances: in and out, numbered, and End show is something else', () => {
  let p = normaliseProgram(null);
  const seen = [];
  for (let song = 1; song <= 5; song += 1) {
    const t = T0 + song * 300_000;
    p = start(p, song % 2 ? 'auto' : 'manual', t).program;
    seen.push([p.perf.n, p.perf.on, p.perf.since]);
    const e = end(p, t + 180_000);
    assert.equal(e.perform, 'end');
    p = e.program;
    assert.deepEqual([p.perf.on, p.perf.n, p.perf.until, directing(p)], [false, song, t + 180_000, 'rest'], 'ended, and it remembers which one it was');
  }
  assert.deepEqual(seen.map((s) => s[0]), [1, 2, 3, 4, 5]);
  assert.ok(seen.every((s) => s[1] === true));
});

test('two people pressing the same button is not an error, and not two performances', () => {
  const one = start(null, 'auto').program;
  const again = start(one, 'auto', T0 + 500);
  assert.deepEqual([again.changed, again.perform, again.program.perf.n, again.program.perf.since], [false, null, 1, T0]);
  // The second press chose somebody else to cut: the same performance, in other hands.
  const other = start(one, 'manual', T0 + 900);
  assert.deepEqual([other.changed, other.perform, other.program.perf.n, other.program.perf.direction, other.program.mode], [true, null, 1, 'manual', 'manual']);
  const done = end(one, T0 + 5000).program;
  const twice = end(done, T0 + 6000);
  assert.deepEqual([twice.changed, twice.perform, twice.program.perf.until], [false, null, T0 + 5000]);
  assert.deepEqual(end(null, T0).changed, false, 'ending when none is on changes nothing');
});

test('inside one: a hand on a camera takes over, Auto hands it back to whoever was asked', () => {
  const cue = start(null, 'cue').program;
  const taken = applyProgramChange(cue, { take: 'close' }, { by: 'artist', now: T0 + 4000 }).program;
  assert.deepEqual([taken.mode, directing(taken), taken.perf.direction], ['manual', 'hand', 'cue']);
  const back = applyProgramChange(taken, { mode: 'auto' }, { by: 'artist', now: T0 + 6000 }).program;
  assert.equal(directing(back), 'cue', 'back to the saved cuts, which is what this performance was given to');
  // A cue's own cut, and the director's, do not take over.
  assert.equal(directing(applyProgramChange(cue, { take: 'side' }, { by: 'cue', now: T0 + 1000 }).program), 'cue');
  const auto = start(null, 'auto').program;
  assert.equal(directing(applyProgramChange(auto, { take: 'close' }, { by: 'director', now: T0 + 9000 }).program), 'auto');
  // Auto pressed in a performance being cut by hand asks the director.
  const hand = start(null, 'manual').program;
  const asked = applyProgramChange(hand, { mode: 'auto' }, { by: 'controller', now: T0 + 2000 }).program;
  assert.deepEqual([asked.perf.direction, directing(asked)], ['auto', 'auto']);
});

test('it ends on the main camera, and between performances a camera can still be taken by hand', () => {
  let p = start(null, 'auto').program;
  p = applyProgramChange(p, { take: 'close' }, { by: 'director', now: T0 + 9000 }).program;
  const e = end(p, T0 + 20_000);
  assert.deepEqual([e.program.cut, e.cutChanged, e.program.cutSeq, e.program.at], ['main', true, 2, T0 + 20_000], 'where an artist talking is looked for');
  const onMain = end(start(null, 'auto').program, T0 + 20_000);
  assert.deepEqual([onMain.program.cut, onMain.cutChanged, onMain.program.cutSeq], ['main', false, 0], 'already there: no cut');
  const talk = applyProgramChange(e.program, { take: 'side' }, { by: 'artist', now: T0 + 30_000 });
  assert.deepEqual([talk.changed, talk.program.cut, directing(talk.program)], [true, 'side', 'rest']);
});

test('every screen hears it at once: the room\'s note carries the performance', () => {
  const p = start(null, 'cue').program;
  const heard = readProgramNote(programNote(p));
  assert.deepEqual(heard.perf, p.perf);
  assert.equal(directing({ mode: heard.mode, perf: heard.perf }), 'cue');
  assert.ok(!('perf' in JSON.parse(programNote(normaliseProgram(null)))), 'a show with none yet says nothing about it');
  assert.deepEqual(readProgramNote('not json').perf, { on: false, n: 0, since: 0, until: 0, direction: null });
  // Half-written or tampered values are made whole.
  assert.deepEqual(cleanPerf({ on: true }), { on: false, n: 0, since: 0, until: 0, direction: null }, 'on with no number is not on');
  assert.deepEqual(cleanPerf({ on: true, n: 2, since: T0, direction: 'x', until: 5 }), { on: true, n: 2, since: T0, until: 0, direction: 'manual' });
  assert.deepEqual(cleanPerf({ on: false, n: 2, since: T0, until: T0 + 9, direction: 'auto' }), { on: false, n: 2, since: T0, until: T0 + 9, direction: 'auto' });
});

test('the words: three answers, why one cannot be chosen, the clock, and who is cutting', () => {
  assert.deepEqual(PERFORM_CHOICES.map((c) => c.key), [...PERFORM_DIRECTIONS], 'the same three, in the same order');
  assert.deepEqual(PERFORM_CHOICES.map((c) => c.label), ['My saved cuts', 'Auto director', 'By hand']);
  assert.equal(performChoice('auto').label, 'Auto director'); assert.equal(performChoice('x'), null);
  assert.equal(cueChoiceBlocked({ cues: 4, trackLoaded: true }), null);
  assert.match(cueChoiceBlocked({ cues: 0, trackLoaded: true }), /no saved cuts yet/);
  assert.match(cueChoiceBlocked({ cues: 0, trackLoaded: false }), /Load a track/);
  const on = start(null, 'auto').program;
  assert.equal(performClock(on.perf, T0 + 83_000), '1:23');
  assert.equal(performClock(on.perf, T0 - 5), '0:00');
  assert.equal(performClock(null), '0:00');
  assert.match(performLine(null), /^Tap Perform when a song starts\. Talking between songs is not recorded/);
  assert.match(performLine(end(on, T0 + 9000).program), /^Performance 1 has ended\. Nothing is being recorded for the director until the next one\./);
  assert.match(performLine(on), /^The director is cutting this performance\. Take a camera/);
  assert.match(performLine(on, { cameras: 1 }), /nothing to cut between/);
  assert.match(performLine(start(null, 'cue').program), /^Your saved cuts are cutting this performance/);
  assert.match(performLine(start(null, 'manual').program), /^You are cutting this performance\.$/);
  assert.match(performLine(applyProgramChange(on, { take: 'close' }, { by: 'artist', now: T0 + 1 }).program), /Press Auto to hand it back to the director/);
  for (const s of [performLine(null), performLine(on), ...PERFORM_CHOICES.flatMap((c) => [c.label, c.line])]) assert.ok(!/\u2014/.test(s));
});

test('which bins of a chunk of sound fell inside a performance', () => {
  const bins = { bin_ms: 500, b: [[1], [2], [3], [4], [5], [6]] };   // 0 to 3000 ms after `at`
  const at = 10_000;
  assert.deepEqual(binsInPerformances(bins, at, []), [], 'talking: none');
  assert.deepEqual(binsInPerformances(bins, at, [{ n: 1, from: 0, to: Infinity }]), [{ n: 1, startMs: 10_000, b: bins.b }]);
  assert.deepEqual(binsInPerformances(bins, at, [{ n: 1, from: 11_000, to: Infinity }]), [{ n: 1, startMs: 11_000, b: [[3], [4], [5], [6]] }], 'from its start');
  assert.deepEqual(binsInPerformances(bins, at, [{ n: 1, from: 0, to: 11_500 }]), [{ n: 1, startMs: 10_000, b: [[1], [2], [3]] }], 'to its end');
  assert.deepEqual(binsInPerformances(bins, at, [{ n: 1, from: 10_200, to: 10_700 }]), [{ n: 1, startMs: 10_500, b: [[2]] }], 'a bin belongs to the performance its start falls in');
  // One song ends and the next begins inside the same chunk: two runs, and the talk between them is in neither.
  assert.deepEqual(binsInPerformances(bins, at, [{ n: 2, from: 12_000, to: Infinity }, { n: 1, from: 0, to: 11_000 }]), [{ n: 1, startMs: 10_000, b: [[1], [2]] }, { n: 2, startMs: 12_000, b: [[5], [6]] }]);
  assert.deepEqual(binsInPerformances(bins, at, [{ n: 1, from: 20_000, to: Infinity }, { n: 0.5, from: 0 }, null]), [], 'one that starts after the chunk, and anything that is not a window');
  assert.deepEqual(binsInPerformances(null, at, [{ n: 1, from: 0, to: Infinity }]), []);
  assert.deepEqual(binsInPerformances({ bin_ms: 0, b: [[1]] }, at, [{ n: 1, from: 0, to: Infinity }]), []);
});

test('a decision says which performance it was in, and the review says so too', () => {
  assert.equal(DECISION_SCHEMA, 3);
  const before = start(null, 'manual').program;
  const made = applyProgramChange(before, { take: 'close' }, { by: 'artist', now: T0 + 7000 });
  const payload = programmeDecision({ before, after: made.program, by: 'artist', startedAtMs: T0 - 60_000, now: T0 + 7000 });
  assert.deepEqual([payload.perf, payload.held_ms, payload.cut], [1, 7000, { from: 'main', to: 'close' }], 'the first shot of a performance is measured from its start');
  assert.equal(programmeDecision({ before: normaliseProgram(null), after: applyProgramChange(null, { take: 'side' }, { by: 'artist', now: T0 }).program, by: 'artist' }).perf, null);
  assert.equal(cameraDecision({ role: 'close', change: { zoom: 2 }, perf: 3 }).perf, 3);
  assert.equal(cameraDecision({ role: 'close', change: { zoom: 2 } }).perf, null);
  const rows = cutsForReview([{ decision_id: 'a', decided_at: new Date(T0).toISOString(), payload: { ...payload, type: 'programme' } }], []);
  assert.equal(rows[0].perf, 1);
  assert.ok(read('components/artist/CutReview.jsx').includes("{c.perf ? `Performance ${c.perf} · ` : ''}"));
});

test('the record of a performance: one row when it starts, given its end when it ends, and never a reason a show stops', async () => {
  const calls = [];
  const db = ({ fail = false, hang = false } = {}) => ({ from: (table) => ({
    upsert: (row, opts) => { calls.push({ table, op: 'upsert', row, opts }); return hang ? new Promise(() => {}) : Promise.resolve({ error: fail && table === 'director_performances' ? { message: 'no' } : null }); },
    update: (row) => { const f = {}; const q = { eq: (k, v) => { f[k] = v; return q; }, is: (k, v) => { f[k] = v; calls.push({ table, op: 'update', row, where: f }); return Promise.resolve({ error: fail ? { message: 'no' } : null }); } }; return q; },
  }) });
  const show = { id: 'c1111111-1111-4111-8111-111111111111', room_name: 'show-p', artist_id: 'artist-1', actual_started_at: new Date(T0 - 60_000).toISOString() };
  const perf = start(null, 'cue').program.perf;
  const track = { hash: 'abcdef0123456789', playing: false, position_ms: 0 };
  assert.deepEqual(await startPerformance(db(), { show, slot: 'a', perf, track, by: 'controller' }), { ok: true });
  const made = calls.find((c) => c.table === 'director_performances');
  assert.deepEqual(made.opts, { onConflict: 'session_id,n', ignoreDuplicates: true }, 'a retried start cannot write a performance twice');
  assert.deepEqual(made.row, { session_id: show.id, slot: 'a', n: 1, direction: 'cue', track, started_at: new Date(T0).toISOString(), started_offset_ms: 60_000, started_by: 'controller', schema_version: 3 });
  assert.ok(calls.some((c) => c.table === 'director_sessions'), 'the show\'s record is opened first');
  assert.deepEqual(await endPerformance(db(), { show, n: 1, until: T0 + 200_000, by: 'artist' }), { ok: true });
  assert.deepEqual(calls.at(-1), { table: 'director_performances', op: 'update', row: { ended_at: new Date(T0 + 200_000).toISOString(), ended_offset_ms: 260_000, ended_by: 'artist' }, where: { session_id: show.id, n: 1, ended_at: null } }, 'only one that has not ended');
  // Nothing to write, a database that says no, and one that never answers.
  assert.deepEqual(await startPerformance(db(), { show, perf: normaliseProgram(null).perf }), { ok: false, skipped: true });
  assert.deepEqual(await endPerformance(db(), { show, n: 0 }), { ok: false, skipped: true });
  assert.deepEqual(await startPerformance(db({ fail: true }), { show: { ...show, id: 'c2222222-1111-4111-8111-111111111111' }, perf }), { ok: false });
  assert.deepEqual(await endPerformance(db({ fail: true }), { show, n: 1 }), { ok: false });
  const began = Date.now();
  assert.deepEqual(await startPerformance(db({ hang: true }), { show: { ...show, id: 'c3333333-1111-4111-8111-111111111111' }, perf }), { ok: false });
  assert.ok(Date.now() - began < 2500, 'given up on, not waited for');
});

test('the data only fires inside a performance: every place that writes for training asks first', () => {
  const prog = read('app/api/artist/shows/[id]/program/route.js');
  assert.ok(prog.includes("for (const k of ['take', 'mode', 'look', 'transition', 'perform', 'direction'])"));
  assert.ok(prog.includes('const logging = result.changed && !result.perform && perf.on ? (async () => {'), 'a change is a decision row only while a performance is on');
  assert.ok(prog.includes("await startPerformance(admin, { show, slot, perf, track: soundBeside(body.audio)?.track || null, by: who });"));
  assert.ok(prog.includes('await endPerformance(admin, { show, n: perf.n, until: perf.until, by: who });'));
  const tick = read('app/api/artist/shows/[id]/tick/route.js');
  assert.ok(tick.includes("if (show.performance_mode !== 'versus' && directing(program) === 'auto') {"), 'the director');
  assert.ok(tick.includes('if (legacy.program.perf.on) await logDecision('), 'a cut from an older app');
  assert.ok(tick.includes('logAudio(admin, { show, slot, bins: sound.bins, track: sound.track, perf: program.perf })'), 'the sound facts');
  assert.ok(tick.includes('perf: program.perf.on ? program.perf.n : null'), 'the director\'s move');
  const pair = read('app/api/camfeed/pair/route.js');
  assert.ok(pair.includes('if (show?.actual_started_at && !show.actual_ended_at && perf.on) {'), 'a move asked of a camera');
  assert.ok(pair.includes('payload.perf = perf.n;'));
  const endRoute = read('app/api/artist/shows/[id]/end/route.js');
  assert.ok(endRoute.includes("if (openPerf.on) await endPerformance(admin, { show, n: openPerf.n, by: 'show-end' });"), 'a performance still on when the show is ended ends with it');
  assert.ok(read('components/artist/StudioBoard.jsx').includes("getMode: useCallback(() => (directing(programRef.current) === 'cue' ? 'auto' : 'manual'), [programRef]),"), 'the sheet cuts only a performance given to it');
});

test('the button is on every screen that runs a show: the board, the stand-alone controller and the phone', () => {
  const board = read('components/artist/StudioBoard.jsx');
  assert.ok(board.includes('{live && !isVersus && !isGroup ? <PerformBar program={program}'), 'a solo show; a Versus and a group show have their own stage');
  assert.ok(board.includes("onStart={(direction) => change({ perform: 'start', direction })} onEnd={() => change({ perform: 'end' })}"));
  assert.ok(board.includes('cueBlocked={publish.elsewhere ? null : cueChoiceBlocked({ cues: cueList.length, trackLoaded: Boolean(cueSheet) || cueList.length > 0 })}'), 'a computer that is not the one performing cannot know which track is loaded, and does not say no');
  assert.ok(board.includes('{live && program.perf.on ? <CutThumbs'), 'a cut is only judged where it is recorded');
  const bar = read('components/artist/board/PerformBar.jsx');
  for (const id of ['board-perform-go', 'board-perform-end', 'board-perform-status', 'board-perform-line', 'board-perform-cancel', 'board-perform-${c.key}']) assert.ok(bar.includes(id), id);
  assert.ok(bar.includes('PERFORM_CHOICES.map')); assert.ok(bar.includes('performLine(program, { cameras })'));
  assert.ok(read('components/artist/ControlScreen.jsx').includes("<PerformBar program={program} cameras={cameras.length} onStart={(direction) => change({ perform: 'start', direction })} onEnd={() => change({ perform: 'end' })} />"));
  const css = read('app/viewer.css');
  assert.ok(css.includes('.v-live .v-board-perform-go { min-height: 56px;'));
  assert.ok(css.includes('.v-live .v-board-perform-end { min-height: 48px;'));
  const phone = read('native/app/artist/console/[id].js');
  assert.match(phone, /\{live && !versus && !signedOut && !ownCamera\.elsewhere && !ownCamera\.rejoining && ownCamera\.phase === OWN_CAMERA_LIVE \? \(\n\s+<PerformBar/);
  assert.ok(phone.includes("onAsk={() => setSheet('perform')}"), 'on the performer\'s screen the question is asked in a sheet, clear of the comments');
  assert.ok(phone.includes("onStart={(direction) => { clearRefused(); change({ perform: 'start', direction }); setSheet(null);"));
  assert.ok(phone.includes("onEnd={() => { change({ perform: 'end' });"));
  const nbar = read('native/src/console/PerformBar.js');
  for (const id of ['perform-go', 'perform-end', 'perform-status', 'perform-cancel', 'perform-${c.key}']) assert.ok(nbar.includes(id), id);
  assert.ok(nbar.includes('minHeight: compact ? 44 : 48')); assert.ok(nbar.includes('minHeight: 48')); assert.ok(nbar.includes('minHeight: 56'));
  assert.ok(nbar.includes("from '@loud/lib/director/performances.js'"), 'the same words as the website');
  const desk = read('native/src/console/ControllerPage.js');
  assert.ok(desk.includes("onStart={(direction) => change({ perform: 'start', direction }, by)} onEnd={() => change({ perform: 'end' }, by)}"));
  assert.ok(desk.includes('<Chip label="Back" onPress={onDone} testID="control-done" wide />'), 'the way back is no longer called Perform');
});

test('the table: closed to every browser key, one row per performance per show, and the number on the sound and the recordings', () => {
  const sql = read('supabase/migrations/20261220140000_director_performances.sql');
  assert.match(sql, /create table if not exists director_performances/);
  assert.match(sql, /direction\s+text not null check \(direction in \('cue', 'auto', 'manual'\)\)/);
  assert.match(sql, /unique \(session_id, n\)/);
  assert.match(sql, /alter table director_performances enable row level security;/);
  assert.match(sql, /revoke all on director_performances from anon, authenticated;/);
  assert.doesNotMatch(sql, /create policy/i);
  assert.match(sql, /alter table director_audio\s+add column if not exists performance integer;/);
  assert.match(sql, /notify pgrst, 'reload schema';\s*$/);
  const back = read('supabase/rollbacks/20261220140000_director_performances.sql');
  assert.match(back, /drop table if exists director_performances;/);
  assert.match(back, /alter table if exists director_audio\s+drop column if exists performance;/);
  assert.match(read('supabase/tests/director_performances_access.sql'), /FAIL: authenticated inserted director_performances/);
});
