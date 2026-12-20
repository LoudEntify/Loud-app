// The sound facts of a show (lib/audio/soundFacts.js). Korey, 20 Dec
// 2026: "implement the sound facts beside each decision."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createSoundFacts, toDb, rmsOf, cleanSoundNow, cleanSoundBins, cleanTrackNow, cleanSoundReport, soundBeside,
  SOUND_BIN_MS, SOUND_CHUNK_MS, SOUND_MAX_BINS, SOUND_FACTS_V,
} from '../lib/audio/soundFacts.js';
import { programmeDecision, cameraDecision } from '../lib/director/decisionLog.js';
import { logAudio } from '../lib/director/decisionStore.js';
import { normaliseProgram, applyProgramChange } from '../lib/program.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const ROOM = 0.002;   // about -54 dB: a quiet room
const VOICE = 0.2;    // about -14 dB: somebody singing

// Feeds a level for a while at a given rate, the way a device would.
function rig(stepMs = 50) {
  const f = createSoundFacts();
  let t = 1_000_000;
  const feed = (ms, rms) => { for (let i = 0; i < ms / stepMs; i += 1) { t += stepMs; f.push({ t, rms }); } };
  // Eight syllables: a sharp attack, a held note, a short dip between.
  const sing = (n = 8) => { for (let i = 0; i < n; i += 1) { feed(250, VOICE); feed(100, 0.03); } };
  return { f, feed, sing, at: () => t };
}

test('the arithmetic of level', () => {
  assert.equal(toDb(1), 0); assert.equal(Math.round(toDb(0.1)), -20); assert.equal(toDb(0), -90); assert.equal(toDb(-3), -90); assert.equal(toDb(NaN), -90);
  assert.ok(Math.abs(rmsOf(new Float32Array([0.5, -0.5, 0.5, -0.5])) - 0.5) < 1e-6);
  assert.equal(rmsOf(new Float32Array(0)), 0); assert.equal(rmsOf(null), 0);
});

test('a quiet room is not a voice, a sung phrase is, and its end is known to the moment', () => {
  const { f, feed, sing, at } = rig();
  assert.equal(f.now(), null, 'nothing measured: nothing claimed');
  feed(3000, ROOM);
  let n = f.now(at());
  assert.deepEqual([n.v, n.voice, n.voice_ms, n.onsets], [SOUND_FACTS_V, false, 0, 0]);
  assert.ok(n.level < -50 && n.energy < 0.3, JSON.stringify(n));
  sing(8);   // 2.8 seconds of singing
  n = f.now(at());
  assert.equal(n.voice, true);
  assert.ok(n.voice_ms >= 2500 && n.voice_ms <= 2900, `the phrase has been going about 2.8 s, got ${n.voice_ms}`);
  assert.equal(n.quiet_ms, 0);
  assert.ok(n.onsets >= 1 && n.onsets <= 3, `about two attacks a second, got ${n.onsets}`);
  assert.ok(n.energy > 0.7 && n.level > -30, JSON.stringify(n));
  // a breath shorter than the hang is not the end of the phrase
  feed(300, ROOM);
  assert.equal(f.now(at()).voice, true, 'a breath is not "stopped"');
  feed(1700, ROOM);
  n = f.now(at());
  assert.equal(n.voice, false);
  assert.ok(n.quiet_ms >= 1900 && n.quiet_ms <= 2100, `it stopped when the level fell, two seconds ago, got ${n.quiet_ms}`);
});

test('a loud room and a quiet one give the same answers: everything is judged against the room', () => {
  for (const room of [0.0005, 0.002, 0.01]) {
    const { f, feed, at } = rig();
    feed(6000, room);
    assert.equal(f.now(at()).voice, false, `room at ${room} is not a voice`);
    feed(1500, room * 40);
    assert.equal(f.now(at()).voice, true, `32 dB above a room at ${room} is`);
  }
  // a singer who starts at once, before the room has been heard: found out at the first breath
  { const { f, feed, at } = rig(); feed(1500, VOICE); feed(600, ROOM); feed(1000, VOICE); assert.equal(f.now(at()).voice, true, 'singing from the first reading is recognised after the first gap'); }
  // a long held note does not become "the room"
  const { f, feed, at } = rig();
  feed(3000, ROOM); feed(60000, VOICE);
  assert.equal(f.now(at()).voice, true, 'a minute of singing is still singing');
});

test('the same facts at the phone\'s rate (ten readings a second) as at the website\'s (twenty)', () => {
  const answers = [50, 100].map((step) => { const { f, feed, sing, at } = rig(step); feed(3000, ROOM); sing(8); feed(2000, ROOM); const n = f.now(at()); return [n.voice, Math.round(n.quiet_ms / 500), n.level]; });
  assert.deepEqual(answers[0], answers[1]);
});

test('half-second bins: kept on the device until the server has them, sent in chunks of twenty seconds', () => {
  const { f, feed, sing, at } = rig();
  feed(3000, ROOM); sing(8); feed(2000, ROOM);
  assert.equal(f.peek(at()), null, 'under twenty seconds waiting: the heartbeat carries no chunk');
  feed(SOUND_CHUNK_MS, ROOM);
  const chunk = f.peek(at());
  assert.equal(chunk.bin_ms, SOUND_BIN_MS);
  assert.ok(chunk.n >= 40 && chunk.n === chunk.b.length);
  assert.ok(chunk.from_ago_ms >= chunk.n * SOUND_BIN_MS && chunk.from_ago_ms < chunk.n * SOUND_BIN_MS + 1000, 'how long ago the first bin began, so the server needs no clock in common');
  const sung = chunk.b.filter((b) => b[1] === 1);
  assert.ok(sung.length >= 5 && sung.length <= 7, `about six of the bins hold the 2.8 s phrase, got ${sung.length}`);
  assert.ok(sung.filter((b) => b[0] > -35).length >= sung.length - 2 && chunk.b.filter((b) => b[1] === 0).every((b) => b[0] < -30 && Number.isInteger(b[0])), 'level per bin, in whole dB (a bin at the edge of the phrase holds some of each)');
  assert.ok(sung.reduce((a, b) => a + b[2], 0) >= 5, 'the attacks are counted in the bins they fell in');
  // the heartbeat failed: nothing is lost. It succeeded: exactly those bins are forgotten.
  assert.equal(f.peek(at()).n, chunk.n);
  f.commit(chunk.n);
  assert.equal(f.pending(), 0);
  // a device left running with no server never grows without end
  feed(SOUND_MAX_BINS * SOUND_BIN_MS * 2, ROOM);
  assert.ok(f.pending() <= SOUND_MAX_BINS);
  // the chunk is small: this is not audio
  assert.ok(JSON.stringify(chunk).length < 1200, `a twenty second chunk is ${JSON.stringify(chunk).length} bytes`);
});

test('what a device sends is checked as a stranger\'s: the known fields, in range, or nothing', () => {
  const good = { v: 1, age_ms: 40, level: -21, floor: -57, voice: true, voice_ms: 2650, quiet_ms: 0, onsets: 1.8, energy: 0.91 };
  assert.deepEqual(cleanSoundNow({ ...good, extra: 'x', audio: 'AAAA' }), good, 'nothing else rides along');
  assert.deepEqual(cleanSoundNow({ v: 1, level: -500, energy: 7, onsets: 999, voice: 'yes' }), { v: 1, age_ms: 0, level: -90, floor: -90, voice: false, voice_ms: 0, quiet_ms: 0, onsets: 20, energy: 1 });
  for (const bad of [null, 'loud', {}, { v: 2, level: -20 }, { v: 1 }, { v: 1, level: 'x' }]) assert.equal(cleanSoundNow(bad), null);
  const bins = { v: 1, bin_ms: 500, from_ago_ms: 20500, n: 2, b: [[-54, 0, 0], [-21.4, 1, 2]] };
  assert.deepEqual(cleanSoundBins(bins), { v: 1, bin_ms: 500, from_ago_ms: 20500, n: 2, b: [[-54, 0, 0], [-21, 1, 2]] });
  assert.equal(cleanSoundBins({ ...bins, b: [['loud', 1, 0]] }), null, 'one bad bin refuses the chunk: half a chunk would be a hole nobody could see');
  assert.equal(cleanSoundBins({ ...bins, b: new Array(SOUND_MAX_BINS + 1).fill([-50, 0, 0]) }), null, 'no more than two minutes in one piece');
  assert.equal(cleanSoundBins({ ...bins, b: [] }), null);
  assert.equal(cleanSoundBins({ ...bins, from_ago_ms: 'yesterday' }), null);
  assert.deepEqual(cleanTrackNow({ hash: 'ABCDEF0123456789', playing: true, position_ms: 4200.4, name: 'private' }), { hash: 'abcdef0123456789', playing: true, position_ms: 4200 });
  assert.equal(cleanTrackNow({ hash: 'not a hash' }), null);
  assert.equal(cleanSoundReport({}), null); assert.equal(cleanSoundReport(null), null);
  assert.deepEqual(Object.keys(cleanSoundReport({ now: good })), ['now', 'bins', 'track']);
  // beside a decision: the facts and where the track was, flat
  assert.deepEqual(soundBeside({ now: good, track: { hash: 'abcdef0123456789', playing: true, position_ms: 4200 } }), { ...good, track: { hash: 'abcdef0123456789', playing: true, position_ms: 4200 } });
  assert.equal(soundBeside({ bins }), null, 'a chunk alone is not "the sound now"');
});

test('the sound is beside the decision, and left out cleanly when the device that cut is not the one performing', () => {
  const start = { ...normaliseProgram(null), mode: 'auto' };
  const made = applyProgramChange(start, { take: 'close' }, { by: 'controller', now: 1000 });
  const audio = soundBeside({ now: { v: 1, level: -21, voice: true, voice_ms: 900, onsets: 2, energy: 0.8 } });
  assert.deepEqual(programmeDecision({ before: start, after: made.program, by: 'controller', audio }).audio, audio);
  assert.ok(!('audio' in programmeDecision({ before: start, after: made.program, by: 'controller' })));
  assert.deepEqual(cameraDecision({ role: 'close', change: { zoom: 2 }, audio }).audio, audio);
  assert.ok(!('audio' in cameraDecision({ role: 'close', change: { zoom: 2 } })));
});

test('a chunk is written with the server\'s times, only where it fell inside a performance, and a failed write keeps nothing so the device sends it again', async () => {
  const calls = [];
  // `perfs` is what director_performances holds for the show.
  const admin = ({ fail = false, perfs = [], failRead = false } = {}) => ({ from: (table) => {
    if (table === 'director_performances') { const q = { select: () => q, eq: () => q, lte: () => q, then: (res) => res(failRead ? { error: { message: 'no' } } : { data: perfs }) }; return q; }
    return { upsert: async () => ({ error: null }), insert: async (row) => { calls.push({ table, row }); return { error: fail ? { message: 'no' } : null }; } };
  } });
  const show = { id: 'b1111111-1111-4111-8111-111111111111', room_name: 'show-x', actual_started_at: new Date(1_000_000).toISOString() };
  const bins = cleanSoundBins({ v: 1, bin_ms: 500, from_ago_ms: 20000, n: 2, b: [[-54, 0, 0], [-21, 1, 2]] });
  const iso = (ms) => new Date(ms).toISOString();
  // A performance that covers the whole chunk: every bin is written, with its number.
  const during = [{ n: 1, started_at: iso(1_050_000), ended_at: null }];
  assert.deepEqual(await logAudio(admin({ perfs: during }), { show, slot: 'a', bins, track: null, now: 1_100_000 }), { ok: true, kept: 2, stored: 2 });
  const row = calls.at(-1).row[0];
  assert.equal(calls.at(-1).table, 'director_audio');
  assert.deepEqual([row.session_id, row.slot, row.bin_ms, row.bins, row.started_at, row.offset_ms, row.performance], [show.id, 'a', 500, [[-54, 0, 0], [-21, 1, 2]], iso(1_080_000), 80_000, 1]);
  // Korey, 20 Dec: the data "only fires ... when the perform button is tapped". Talking: nothing is written, and the device may forget the bins.
  const before = calls.length;
  assert.deepEqual(await logAudio(admin({ perfs: [] }), { show, bins, now: 1_100_000 }), { ok: true, kept: 2, stored: 0 });
  assert.equal(calls.length, before);
  // A performance that started half way through the chunk: only the bins from its start.
  assert.deepEqual(await logAudio(admin({ perfs: [{ n: 2, started_at: iso(1_080_500), ended_at: null }] }), { show, bins, now: 1_100_000 }), { ok: true, kept: 2, stored: 1 });
  assert.deepEqual([calls.at(-1).row[0].bins, calls.at(-1).row[0].started_at, calls.at(-1).row[0].performance], [[[-21, 1, 2]], iso(1_080_500), 2]);
  // One that ended half way through: only the bins before its end. Its tail arrives after End performance was pressed, and is still kept.
  assert.deepEqual(await logAudio(admin({ perfs: [{ n: 3, started_at: iso(1_000_000), ended_at: iso(1_080_500) }] }), { show, bins, now: 1_100_000 }), { ok: true, kept: 2, stored: 1 });
  assert.deepEqual([calls.at(-1).row[0].bins, calls.at(-1).row[0].performance], [[[-54, 0, 0]], 3]);
  // The programme says a performance is on and its row has not been read back yet: the programme is believed.
  assert.deepEqual(await logAudio(admin({ perfs: [] }), { show, bins, perf: { on: true, n: 4, since: 1_000_000 }, now: 1_100_000 }), { ok: true, kept: 2, stored: 2 });
  assert.equal(calls.at(-1).row[0].performance, 4);
  // A write or a read that fails keeps nothing, so the device sends the chunk again.
  assert.deepEqual(await logAudio(admin({ fail: true, perfs: during }), { show: { ...show, id: 'b2222222-1111-4111-8111-111111111111' }, bins, now: 1_100_000 }), { ok: false, kept: 0, stored: 0 });
  assert.deepEqual(await logAudio(admin({ failRead: true }), { show, bins, now: 1_100_000 }), { ok: false, kept: 0, stored: 0 });
  assert.deepEqual(await logAudio(admin(), { show, bins: null }), { ok: false, kept: 0, stored: 0 });
});

test('both devices measure, send on the heartbeat and with each cut, and no audio is sent', () => {
  const web = read('lib/board/useSoundFacts.js');
  assert.match(web, /analyser\.getFloatTimeDomainData\(buffer\)/);
  assert.match(web, /facts\.current\.push\(\{ t: Date\.now\(\), rms: rmsOf\(buffer\) \}\)/, 'one number per reading goes in');
  const phone = read('native/src/soundFacts.js');
  assert.match(phone, /meterSource\(chain\) === 'broadcast' && Number\.isFinite\(chain\.rms\)/, 'only while the chain holds the microphone');
  const board = read('components/artist/StudioBoard.jsx');
  assert.match(board, /useSoundFacts\(\{ analyser: nodes\?\.inputAnalyser \|\| null, active: Boolean\(live && !publish\.elsewhere && nodes\) \}\)/, 'only where this computer performs');
  assert.match(board, /audio: soundRef\.current\?\.report\(\) \|\| undefined/);
  assert.match(board, /if \(r\.ok && r\.data\?\.audioKept\) soundRef\.current\?\.kept\(r\.data\.audioKept\);/);
  const consoleSrc = read('native/app/artist/console/[id].js');
  assert.match(consoleSrc, /audio: soundRef\.current\?\.report\(\) \|\| undefined/);
  assert.match(consoleSrc, /getAudio: \(\) => soundRef\.current\?\.now\(\) \|\| null/);
  assert.match(read('lib/board/useProgramme.js'), /audio: getAudioRef\.current\?\.\(\) \|\| undefined/);
  assert.match(read('native/src/useProgram.js'), /audio: getAudioRef\.current\?\.\(\) \|\| undefined/);
  const tick = read('app/api/artist/shows/[id]/tick/route.js');
  assert.match(tick, /const sound = cleanSoundReport\(body\.audio\);/);
  assert.match(tick, /sound\?\.bins && show\.actual_started_at && !show\.actual_ended_at \? \(await logAudio\(/, 'kept only while the show is on');
  assert.match(read('app/api/artist/shows/[id]/program/route.js'), /audio: soundBeside\(body\.audio\)/);
  // the table: numbers only, closed to every browser key, append-only, with a test that proves it
  const sql = read('supabase/migrations/20261220120000_director_audio_and_camera_recordings.sql');
  assert.match(sql, /alter table director_audio\s+enable row level security;/);
  assert.doesNotMatch(sql, /create policy/i);
  assert.match(sql, /create trigger director_audio_append_only/);
  assert.ok(fs.existsSync(path.join(root, 'supabase/rollbacks/20261220120000_director_audio_and_camera_recordings.sql')));
  assert.match(read('supabase/tests/director_audio_access.sql'), /FAIL: authenticated inserted director_audio/);
});
