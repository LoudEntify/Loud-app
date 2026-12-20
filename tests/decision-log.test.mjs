// The record of each decision in a show (lib/director/decisionLog.js,
// lib/director/decisionStore.js). Korey, 19 Dec 2026: "with the data we
// can collect now can we get enough flywheel to train our AI?" The cuts
// were not being kept at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { programmeDecision, cameraDecision, contextOf, labelFor, sourceFor, DECISION_SCHEMA } from '../lib/director/decisionLog.js';
import { logDecision, closeSession, LOG_TIMEOUT_MS } from '../lib/director/decisionStore.js';
import { cutsPresent } from '../lib/director/inputs.js';
import { applyProgramChange, normaliseProgram } from '../lib/program.js';
import { techniqueChange } from '../lib/techniques.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const T0 = 1_800_000_000_000;

test('who made a decision: only a person, live or by cue, is a label', () => {
  assert.equal(labelFor('artist'), 'human-live');
  assert.equal(labelFor('controller'), 'human-live');
  assert.equal(labelFor('cue'), 'human-cue');
  assert.equal(labelFor('director'), 'rules', 'a model trained on the rules director\'s own cuts learns the rules');
  // the table's column: the rules director is 'rule'; 'director' is kept for a learned one
  assert.equal(sourceFor('director'), 'rule');
  for (const by of ['artist', 'controller', 'cue']) assert.equal(sourceFor(by), 'artist');
});

test('a cut is written with who, from and to, how long the last shot was held, and what else there was to choose', () => {
  const start = { ...normaliseProgram(null), mode: 'auto' };
  const first = applyProgramChange(start, { take: 'close' }, { by: 'controller', now: T0 + 60_000 });
  const context = contextOf({ cameras: ['main', 'close', 'side', 'close'], settings: { pace: 'lively', techniques: { zoom: true, pan: false, bop: true }, other: 'ignored' }, show: { performance_mode: 'solo', orientation: 'portrait' } });
  assert.deepEqual(context, { cameras: ['close', 'main', 'side'], pace: 'lively', techniques: { zoom: true, pan: false, bop: true }, performance_mode: 'solo', versus_view: null, orientation: 'portrait' });
  const a = programmeDecision({ before: start, after: first.program, by: 'controller', context, startedAtMs: T0, now: T0 + 60_000 });
  assert.deepEqual([a.type, a.by, a.label, a.changed], ['programme', 'controller', 'human-live', ['cut', 'mode']]);
  assert.deepEqual(a.cut, { from: 'main', to: 'close' });
  assert.deepEqual(a.mode, { from: 'auto', to: 'manual' }, 'a cut by a person leaves Auto, and the record says so');
  assert.equal(a.offset_ms, 60_000, 'its place in the show, which joins it to the reactions and the recording');
  assert.equal(a.held_ms, null, 'the first cut of a show left a shot with no start time');
  assert.equal(a.context.cameras.length, 3);
  // the next cut knows how long this shot was held: the seconds a person did not cut are labels too
  const second = applyProgramChange(first.program, { take: 'side' }, { by: 'controller', now: T0 + 72_500 });
  const b = programmeDecision({ before: first.program, after: second.program, by: 'controller', context, startedAtMs: T0, now: T0 + 72_500 });
  assert.equal(b.held_ms, 12_500);
  assert.deepEqual(b.changed, ['cut']);
  // the rules director's cut is marked as such
  const auto = applyProgramChange({ ...second.program, mode: 'auto' }, { take: 'main' }, { by: 'director', now: T0 + 80_000 });
  assert.equal(programmeDecision({ before: { ...second.program, mode: 'auto' }, after: auto.program, by: 'director', now: T0 + 80_000 }).label, 'rules');
  // a cue's cut carries the look it set, in the same record
  const cue = applyProgramChange(auto.program, { take: 'close', look: { camera: 'close', lut: 'film', strength: 1 } }, { by: 'cue', now: T0 + 90_000 });
  const c = programmeDecision({ before: auto.program, after: cue.program, by: 'cue', startedAtMs: T0, now: T0 + 90_000 });
  assert.deepEqual([c.label, c.changed, c.looks.close], ['human-cue', ['cut', 'look'], { lut: 'film', strength: 1 }]);
  // nothing a director would call a decision: nothing written
  assert.equal(programmeDecision({ before: cue.program, after: cue.program, by: 'artist' }), null);
  assert.equal(programmeDecision({ before: null, after: null }), null);
  // before the show starts there is no place in the show to give
  assert.equal(programmeDecision({ before: start, after: first.program, by: 'artist', startedAtMs: NaN }).offset_ms, null);
});

test('a move asked of a camera is written with the lens it was asked of; setting up a camera is not directing', () => {
  const device = { zoom: 1, limits: { min: 1, max: 5 }, facing: 'back', fps: 30 };
  const technique = { kind: 'bop', preset: 'hard', direction: 'up-down', bpm: 96, durationMs: 8000 };
  const { change } = techniqueChange(technique, device);
  const row = cameraDecision({ role: 'close', change, technique, via: 'cue', device, startedAtMs: T0, now: T0 + 5000 });
  assert.deepEqual([row.type, row.by, row.label, row.camera, row.kind], ['camera', 'cue', 'human-cue', 'close', 'bop']);
  assert.deepEqual(row.technique, technique, 'what the artist chose, beside what the lens was asked to do');
  assert.equal(row.move.bpm, 96);
  assert.deepEqual(row.lens, { zoom: 1, limits: { min: 1, max: 5 }, facing: 'back', fps: 30 });
  assert.equal(row.offset_ms, 5000);
  assert.equal(cameraDecision({ role: 'wide', change: { zoom: 2 }, via: 'controller' }).camera, 'main', 'a phone paired as Main is the main camera');
  assert.equal(cameraDecision({ role: 'wide', change: { zoom: 2 }, via: 'controller' }).kind, 'zoom-set');
  assert.equal(cameraDecision({ role: 'close', change: { move: { type: 'zoom', to: 1.3 } }, via: 'director' }).label, 'rules');
  for (const change of [{ facing: 'front' }, { flip: true }, { turned: true }, { fps: 60 }, null]) assert.equal(cameraDecision({ role: 'close', change }), null);
  assert.deepEqual(cutsPresent({ cameras: [{ role: 'close' }, { role: 'wide' }] }), ['main', 'close', 'main']);
  assert.deepEqual(cutsPresent(null), ['main'], 'the artist\'s own device is always one');
});

// A pretend database: records what was asked of it, and can be told to fail or to hang.
function db({ failSession = false, failInsert = false, hang = false, throws = false } = {}) {
  const calls = [];
  const answer = (table, op, row) => {
    calls.push({ table, op, row });
    if (throws) throw new Error('network down');
    if (hang) return new Promise(() => {});
    const error = (table === 'director_sessions' && failSession) || (table === 'director_decisions' && failInsert) ? { message: 'nope' } : null;
    return Promise.resolve({ error });
  };
  const admin = { from: (table) => ({
    upsert: (row, opts) => answer(table, 'upsert', { row, opts }),
    insert: (row) => answer(table, 'insert', row),
    update: (row) => ({ eq: () => ({ is: () => answer(table, 'update', row) }) }),
  }) };
  return { admin, calls };
}
const SHOW = { id: '11111111-1111-4111-8111-111111111111', room_name: 'show-abc', artist_id: '22222222-2222-4222-8222-222222222222', actual_started_at: new Date(T0).toISOString() };

test('written to the store that was designed for it: one session per show with the show\'s own id, one row per decision', async () => {
  const { admin, calls } = db();
  const show = { ...SHOW, id: '33333333-3333-4333-8333-333333333333' };
  const payload = { type: 'programme', label: 'human-live' };
  assert.deepEqual(await logDecision(admin, { show, payload, source: 'artist', slot: 'a', at: T0 + 1000 }), { ok: true });
  assert.deepEqual(calls.map((c) => [c.table, c.op]), [['director_sessions', 'upsert'], ['director_decisions', 'insert']]);
  const session = calls[0].row;
  assert.deepEqual([session.row.id, session.row.kind, session.row.show_id, session.row.artist_id, session.row.schema_version], [show.id, 'show', 'show-abc', show.artist_id, DECISION_SCHEMA]);
  assert.deepEqual(session.opts, { onConflict: 'id', ignoreDuplicates: true }, 'a second server making the same session changes nothing');
  const row = calls[1].row;
  assert.deepEqual([row.session_id, row.kind, row.source, row.slot, row.decided_at, row.schema_version], [show.id, 'intent', 'artist', 'a', new Date(T0 + 1000).toISOString(), DECISION_SCHEMA]);
  assert.match(row.decision_id, /^[0-9a-f-]{36}$/);
  assert.equal(row.payload, payload);
  // the session is made sure of once per server process, not on every cut
  await logDecision(admin, { show, payload, source: 'artist' });
  assert.equal(calls.filter((c) => c.table === 'director_sessions').length, 1);
  // closing it stamps the end, and only once
  assert.deepEqual(await closeSession(admin, show, 'then'), { ok: true });
  assert.deepEqual(calls.at(-1), { table: 'director_sessions', op: 'update', row: { ended_at: 'then' } });
});

test('the show must never stop: a record that cannot be written never fails a cut and never holds it up', async () => {
  const one = (over, id) => logDecision(db(over).admin, { show: { ...SHOW, id }, payload: { type: 'programme' }, source: 'artist' });
  assert.deepEqual(await one({ failSession: true }, 'a1111111-1111-4111-8111-111111111111'), { ok: false });
  assert.deepEqual(await one({ failInsert: true }, 'a2222222-1111-4111-8111-111111111111'), { ok: false });
  assert.deepEqual(await one({ throws: true }, 'a3333333-1111-4111-8111-111111111111'), { ok: false }, 'an error is swallowed, not thrown at the cut');
  // a database that never answers is given up on
  const started = Date.now();
  assert.deepEqual(await one({ hang: true }, 'a4444444-1111-4111-8111-111111111111'), { ok: false });
  assert.ok(Date.now() - started < LOG_TIMEOUT_MS + 600, 'bounded by the timeout');
  // nothing to write is not an error, and asks the database nothing
  const quiet = db();
  assert.deepEqual(await logDecision(quiet.admin, { show: SHOW, payload: null, source: 'artist' }), { ok: false, skipped: true });
  assert.equal(quiet.calls.length, 0);
  assert.deepEqual(await closeSession(db({ throws: true }).admin, SHOW), { ok: false });
});

test('every way a decision is made in a show writes it down', () => {
  const program = read('app/api/artist/shows/[id]/program/route.js');
  assert.match(program, /const logging = result\.changed && !result\.perform && perf\.on \? \(async \(\) => \{/, 'a press on the board or the phone, and a cue');
  assert.match(program, /programmeDecision\(\{ before: normaliseProgram\(before\), after: result\.program, by,/);
  assert.match(program, /const noted = await pushRoomState\([\s\S]{0,160}\);\s*if \(marking\) await marking;\s*if \(logging\) await logging;/, 'started before the room is told and collected after: the cut is not held up');
  assert.match(program, /base = fresh\.program; show\.look = fresh\.look; before = base;/, 'on a retry, the record is against the programme the change really landed on');
  const tick = read('app/api/artist/shows/[id]/tick/route.js');
  assert.match(tick, /source: sourceFor\('director'\), payload: programmeDecision\(\{ before: program, after: made\.program, by: 'director'/, 'the rules director\'s cut');
  assert.match(tick, /payload: cameraDecision\(\{ role, change, via: 'director'/, 'and its move');
  assert.match(tick, /const who = auto \? 'cue' : 'artist';/, 'and a cut from an older app\'s heartbeat');
  const pair = read('app/api/camfeed/pair/route.js');
  assert.match(pair, /if \(row\.context === 'show' && row\.target_room\)/, 'a move in a show; a rehearsal is not a show');
  assert.match(pair, /via: body\.via === 'cue' \? 'cue' : 'controller'/);
  assert.match(pair, /\.eq\('room_name', row\.target_room\)\.eq\('artist_id', userId\)/, 'only against the caller\'s own show');
  assert.match(read('app/api/artist/shows/[id]/end/route.js'), /await closeSession\(admin, show\);/);
  // the followers say a cue's technique came from a cue
  assert.match(read('components/artist/StudioBoard.jsx'), /technique: cue\.technique, via: 'cue'/);
  assert.match(read('native/app/artist/console/[id].js'), /technique: cue\.technique, via: 'cue'/);
  // the table stays closed to every browser key: the migration turned RLS on and added no policy, and a test proves it
  const sql = read('supabase/migrations/20261012010000_director_data_spike.sql');
  assert.match(sql, /alter table director_decisions\s+enable row level security;/);
  assert.doesNotMatch(sql, /create policy/i);
  assert.match(read('supabase/tests/director_spike_access.sql'), /FAIL: anon read director_decisions/);
});
