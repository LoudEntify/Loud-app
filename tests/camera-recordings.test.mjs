// A recording per camera (lib/pipeline/cameraRecordings.js). Korey, 20 Dec
// 2026: "A recording per camera, after the LiveKit plan."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cameraRecordingsOn, camerasToRecord, cameraRecordingPath, keepCameraRecordings, finishCameraRecordings, dueForCameraCheck, forgetCameraCheck,
  isTrackEgress, within, bucketFor, MAX_CAMERAS_RECORDED, CAMERA_CHECK_EVERY_MS,
} from '../lib/pipeline/cameraRecordings.js';
import { LiveKitEgress, isComposite } from '../lib/pipeline/livekitEgress.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const LK = { LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', LIVEKIT_URL: 'wss://lk.example' };
const S3 = { LIVEKIT_S3_ACCESS_KEY: 'a', LIVEKIT_S3_SECRET: 'b', LIVEKIT_S3_ENDPOINT: 'https://s3.example/', LIVEKIT_S3_REGION: 'eu', LIVEKIT_S3_BUCKET: 'recordings' };
// Since 23 Dec (the LiveKit plan is paid) it runs wherever the real recorder does; CAMERA_RECORDINGS=off switches it off.
const ON = { ...LK, ...S3, EGRESS_MODE: 'livekit' };
const T0 = Date.parse('2026-12-20T20:00:00Z');
const SHOW = { id: '11111111-1111-4111-8111-111111111111', room_name: 'show-1', artist_id: 'artist-1', actual_started_at: new Date(T0).toISOString(), actual_ended_at: null };

const video = (sid, extra = {}) => ({ sid, type: 1, source: 1, muted: false, ...extra });
const ROOM = [
  { identity: 'contestant-a-1234', tracks: [video('TR_own'), { sid: 'TR_mic', type: 0, source: 2 }] },
  { identity: 'camfeed-a-close-9f8e7d6c', tracks: [video('TR_close')] },
  { identity: 'camfeed-a-side-0a1b2c3d', tracks: [video('TR_side')] },
  { identity: 'viewer-77', tracks: [] },
  { identity: 'controller-a-1', tracks: [] },
  { identity: 'EG_composite', tracks: [video('TR_eg')] },
];

/** A stand-in for the two tables this touches, which refuses what the real one refuses. */
function fakeAdmin({ consent = null } = {}) {
  const rows = [];
  const api = { rows, writes: [] };
  api.from = (table) => {
    if (table === 'consent_records') { const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: consent == null ? [] : [{ granted: consent }] }) }; return q; }
    assert.equal(table, 'director_camera_recordings');
    return {
      select() { const f = {}; const q = { eq(k, v) { f[k] = v; return q; }, then(res) { res({ data: rows.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v)).map((r) => ({ ...r })) }); } }; return q; },
      async upsert(r, opts) {
        assert.deepEqual(opts, { onConflict: 'egress_id', ignoreDuplicates: true });
        if (r.has_audio !== false) return { error: { message: 'check: has_audio = false' } };
        if (!['main', 'close', 'side', 'spare'].includes(r.role)) return { error: { message: 'check: role' } };
        if (!r.bucket || !r.object_path || !r.device_identity) return { error: { message: 'not null' } };
        if (!rows.some((x) => x.egress_id === r.egress_id)) rows.push({ ...r });
        api.writes.push(['insert', r.egress_id]);
        return { error: null };
      },
      update(patch) { const f = {}; const q = { eq(k, v) { f[k] = v; return q; }, then(res) { for (const r of rows) if (Object.entries(f).every(([k, v]) => r[k] === v)) Object.assign(r, patch); api.writes.push(['update', f.egress_id, patch.status]); res({ error: null }); } }; return q; },
    };
  };
  return api;
}

function fakeLiveKit({ participants = ROOM, exports = [] } = {}) {
  const calls = [];
  let n = 0;
  return {
    calls, exports,
    rooms: { async listParticipants(room) { calls.push(['who', room]); return participants; } },
    egress: {
      async listEgress(q) { calls.push(['list', q]); return q.active ? exports.filter((e) => !e.endedAt) : exports; },
      async startTrackEgress(room, output, trackId) { n += 1; const e = { egressId: `EG_cam${n}`, request: { case: 'track', value: { trackId, output: { case: 'file', value: output } } }, startedAt: 0n, endedAt: 0n, status: 1 }; exports.push(e); calls.push(['start', room, output, trackId]); return e; },
      async stopEgress(id) { calls.push(['stop', id]); const e = exports.find((x) => x.egressId === id); if (e) e.endedAt = BigInt(T0 + 600000) * 1000000n; return {}; },
    },
  };
}

test('on wherever the real recorder runs, off by name, and it says why it cannot run', () => {
  assert.deepEqual(cameraRecordingsOn(ON), { on: true, reason: null }, 'the recorder is set up and nothing says off: on');
  assert.deepEqual(cameraRecordingsOn({ ...ON, CAMERA_RECORDINGS: 'on' }), { on: true, reason: null }, 'the old switch still means on');
  assert.deepEqual(cameraRecordingsOn({ ...ON, CAMERA_RECORDINGS: 'off' }), { on: false, reason: 'off' }, 'switched off by name');
  assert.deepEqual(cameraRecordingsOn({ ...LK, ...S3 }), { on: false, reason: 'no_recorder' }, 'keys and storage but the stand-in recorder: a test server records no cameras');
  assert.deepEqual(cameraRecordingsOn({ ...LK, ...S3, EGRESS_MODE: 'fake' }), { on: false, reason: 'no_recorder' });
  assert.deepEqual(cameraRecordingsOn({ ...S3, EGRESS_MODE: 'livekit' }), { on: false, reason: 'no_livekit' });
  assert.deepEqual(cameraRecordingsOn({ ...LK, EGRESS_MODE: 'livekit' }), { on: false, reason: 'no_storage' });
  assert.equal(bucketFor({ ...ON, CAMERA_RECORDINGS_BUCKET: 'director-cameras' }), 'director-cameras', 'its own bucket when one is named');
});

test('switched off, nothing is asked of LiveKit and nothing is written', async () => {
  for (const env of [{ ...ON, CAMERA_RECORDINGS: 'off' }, { ...LK, ...S3 }]) {
    const admin = fakeAdmin(); const lk = fakeLiveKit();
    const r = await keepCameraRecordings(admin, { show: SHOW, performance: 2, env, clients: lk });
    assert.equal(r.ok, false);
    assert.deepEqual([lk.calls.length, admin.rows.length], [0, 0]);
  }
});

test('the cameras in the room are the performer\'s device and the paired cameras, with the job each holds', () => {
  assert.deepEqual(camerasToRecord(ROOM), [
    { identity: 'contestant-a-1234', trackSid: 'TR_own', role: 'main', slot: 'a' },
    { identity: 'camfeed-a-close-9f8e7d6c', trackSid: 'TR_close', role: 'close', slot: 'a' },
    { identity: 'camfeed-a-side-0a1b2c3d', trackSid: 'TR_side', role: 'side', slot: 'a' },
  ], 'no viewer, no controller, not the compositor, and never the microphone');
  // A phone paired as Main is Main, and the artist's own device takes the first free job (13 Dec).
  const withMain = camerasToRecord([ROOM[0], { identity: 'camfeed-a-main-aaaa1111', tracks: [video('TR_m')] }]);
  assert.deepEqual(withMain.map((c) => [c.trackSid, c.role]), [['TR_own', 'side'], ['TR_m', 'main']]);
  assert.deepEqual(camerasToRecord([{ identity: 'contestant-a-1', tracks: [video('TR_s', { source: 3 })] }, { identity: 'camfeed-a-close-1', tracks: [video('TR_x', { muted: true })] }]), [], 'a shared screen and a camera that is switched off are not pictures to keep');
  assert.deepEqual(camerasToRecord(null), []);
  assert.equal(cameraRecordingPath({ showId: SHOW.id, slot: 'a', role: 'close', trackSid: 'TR_close', now: T0 }), `training/cameras/${SHOW.id}/a-close-TR_close-${T0}`);
  assert.equal(cameraRecordingPath({ showId: '../x', slot: 'a/b', role: 'c d', trackSid: 'TR_1', now: 5 }), 'training/cameras/x/ab-cd-TR_1-5', 'nothing in a name can climb out of the folder');
});

test('each camera gets one recording of its picture alone, written down with its job and its place in the show', async () => {
  const admin = fakeAdmin(); const lk = fakeLiveKit({ exports: [{ egressId: 'EG_show', request: { case: 'roomComposite', value: {} }, endedAt: 0n }] });
  const opened = [];
  const r = await keepCameraRecordings(admin, { show: SHOW, performance: 2, env: ON, clients: lk, ensureSession: async (_a, s) => { opened.push(s.id); return true; }, now: T0 + 4000 });
  assert.deepEqual(r, { ok: true, started: 3, adopted: 0, finished: 0, recording: 3 });
  assert.deepEqual(opened, [SHOW.id], 'the show\'s record is open before a row points at it');
  const starts = lk.calls.filter((c) => c[0] === 'start');
  assert.deepEqual(starts.map((c) => [c[1], c[3]]), [['show-1', 'TR_own'], ['show-1', 'TR_close'], ['show-1', 'TR_side']], 'one video track each: a track export carries that track and no other, so no sound');
  assert.ok(!starts.some((c) => c[3] === 'TR_mic'), 'never the microphone');
  const out = starts[1][2];
  assert.equal(out.filepath, `training/cameras/${SHOW.id}/p2-a-close-TR_close-${T0 + 4000}`, 'a file per camera per performance');
  assert.ok(admin.rows.every((r) => r.performance === 2), 'and each row says which performance it is of');
  assert.deepEqual([out.output.case, out.output.value.bucket, out.output.value.endpoint, out.output.value.forcePathStyle], ['s3', 'recordings', 'https://s3.example', true]);
  assert.deepEqual(admin.rows.map((x) => [x.role, x.slot, x.device_identity, x.track_sid, x.egress_id, x.status, x.has_audio, x.started_offset_ms, x.bucket]), [
    ['main', 'a', 'contestant-a-1234', 'TR_own', 'EG_cam1', 'recording', false, 4000, 'recordings'],
    ['close', 'a', 'camfeed-a-close-9f8e7d6c', 'TR_close', 'EG_cam2', 'recording', false, 4000, 'recordings'],
    ['side', 'a', 'camfeed-a-side-0a1b2c3d', 'TR_side', 'EG_cam3', 'recording', false, 4000, 'recordings'],
  ]);

  // Asked again, by this process or another: the same cameras, nothing new.
  const again = await keepCameraRecordings(admin, { show: SHOW, performance: 2, env: ON, clients: lk, now: T0 + 34000 });
  assert.deepEqual(again, { ok: true, started: 0, adopted: 0, finished: 0, recording: 3 });
  assert.equal(lk.calls.filter((c) => c[0] === 'start').length, 3);

  // The close camera drops and comes back as a new track: its first file is finished, a second begins.
  lk.exports.find((e) => e.egressId === 'EG_cam2').endedAt = 1n;
  const room = ROOM.map((p) => (p.identity.startsWith('camfeed-a-close') ? { ...p, tracks: [video('TR_close2')] } : p));
  lk.rooms.listParticipants = async () => room;
  const back = await keepCameraRecordings(admin, { show: SHOW, performance: 2, env: ON, clients: lk, now: T0 + 64000 });
  assert.deepEqual(back, { ok: true, started: 1, adopted: 0, finished: 1, recording: 3 });
  assert.deepEqual(admin.rows.filter((x) => x.role === 'close').map((x) => [x.track_sid, x.status, x.started_offset_ms]), [['TR_close', 'complete', 4000], ['TR_close2', 'recording', 64000]]);
});

test('a recording LiveKit is running that nobody wrote down is written down, not started twice', async () => {
  const admin = fakeAdmin();
  const lk = fakeLiveKit({ exports: [{ egressId: 'EG_lost', request: { case: 'track', value: { trackId: 'TR_close', output: { case: 'file', value: { filepath: 'training/cameras/x/a-close-TR_close-1' } } } }, startedAt: BigInt(T0 + 9000) * 1000000n, endedAt: 0n }] });
  const r = await keepCameraRecordings(admin, { show: SHOW, performance: 2, env: ON, clients: lk, now: T0 + 30000 });
  assert.deepEqual(r, { ok: true, started: 2, adopted: 1, finished: 0, recording: 3 });
  const lost = admin.rows.find((x) => x.egress_id === 'EG_lost');
  assert.deepEqual([lost.role, lost.device_identity, lost.object_path, lost.started_offset_ms], ['close', 'camfeed-a-close-9f8e7d6c', 'training/cameras/x/a-close-TR_close-1', 9000], 'with the time LiveKit says it began');
  assert.ok(!lk.calls.some((c) => c[0] === 'start' && c[3] === 'TR_close'));
});

test('consent, a show that is not live, a ceiling on the bill, and a LiveKit that is down', async () => {
  const lk = fakeLiveKit();
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: SHOW, performance: 2, trainingAllowed: false, env: ON, clients: lk }), { ok: false, reason: 'no_consent' });
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: { ...SHOW, actual_started_at: null }, env: ON, clients: lk }), { ok: false, reason: 'not_live' });
  // Korey, 20 Dec: the data "only fires ... when the perform button is tapped". No performance, no recording.
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: SHOW, env: ON, clients: lk }), { ok: false, reason: 'not_performing' });
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: SHOW, performance: 0, env: ON, clients: lk }), { ok: false, reason: 'not_performing' });
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: { ...SHOW, actual_ended_at: 'x' }, env: ON, clients: lk }), { ok: false, reason: 'not_live' });
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: SHOW, performance: 2, env: ON, clients: lk, ensureSession: async () => false }), { ok: false, reason: 'no_session' });
  assert.equal(lk.calls.length, 0, 'none of those asked LiveKit anything');

  const many = Array.from({ length: 9 }, (_, i) => ({ identity: `camfeed-a-close-${i}`, tracks: [video(`TR_${i}`)] }));
  const big = fakeLiveKit({ participants: many });
  assert.equal((await keepCameraRecordings(fakeAdmin(), { show: SHOW, performance: 2, env: ON, clients: big })).started, MAX_CAMERAS_RECORDED);

  const down = fakeLiveKit(); down.rooms.listParticipants = async () => { throw new Error('503 from LiveKit'); };
  assert.deepEqual(await keepCameraRecordings(fakeAdmin(), { show: SHOW, performance: 2, env: ON, clients: down }), { ok: false, reason: '503 from LiveKit' }, 'reported, never thrown: the show must never stop');
  const refuses = fakeLiveKit(); refuses.egress.startTrackEgress = async () => { throw new Error('concurrent egress limit reached'); };
  const lim = await keepCameraRecordings(fakeAdmin(), { show: SHOW, performance: 2, env: ON, clients: refuses });
  assert.deepEqual([lim.ok, lim.started, lim.lastError], [true, 0, 'concurrent egress limit reached'], 'on the free plan LiveKit says no, and that is all that happens');
});

test('at the end of a performance, or of the show, every camera is stopped and its row closed with the file LiveKit wrote', async () => {
  const admin = fakeAdmin(); const lk = fakeLiveKit();
  await keepCameraRecordings(admin, { show: SHOW, performance: 2, env: ON, clients: lk, now: T0 + 1000 });
  lk.exports[1].status = 4;   // one of them failed
  lk.exports[2].fileResults = [{ filename: `training/cameras/${SHOW.id}/a-side-TR_side-${T0 + 1000}.mp4` }];
  const r = await finishCameraRecordings(admin, { show: { ...SHOW, actual_ended_at: 'now' }, env: { ...ON, CAMERA_RECORDINGS: 'off' }, clients: lk, now: T0 + 601000 });
  assert.deepEqual(r, { ok: true, finished: 3 }, 'closed even with the switch off again: a show that started with it on is always closed');
  assert.deepEqual(lk.calls.filter((c) => c[0] === 'stop').map((c) => c[1]), ['EG_cam1', 'EG_cam2', 'EG_cam3']);
  assert.deepEqual(admin.rows.map((x) => x.status), ['complete', 'failed', 'complete']);
  assert.ok(admin.rows.every((x) => x.ended_at === new Date(T0 + 600000).toISOString()), 'the time LiveKit says each one ended');
  assert.ok(admin.rows[2].object_path.endsWith('.mp4'), 'the name LiveKit chose, with the ending that fits how the phone encoded it');
  assert.deepEqual(await finishCameraRecordings(admin, { show: SHOW, env: ON, clients: lk }), { ok: true, finished: 0 }, 'nothing left to close');
  assert.deepEqual(await finishCameraRecordings(fakeAdmin(), { show: SHOW, env: {}, clients: null }), { ok: true, finished: 0 }, 'a show that never had any asks LiveKit nothing');
});

test('one question per show per half minute per process, and never longer than the heartbeat can wait', async () => {
  forgetCameraCheck('s1');
  assert.equal(dueForCameraCheck('s1', 1_000_000), true);
  assert.equal(dueForCameraCheck('s1', 1_000_000 + CAMERA_CHECK_EVERY_MS - 1), false);
  assert.equal(dueForCameraCheck('s2', 1_000_000), true, 'another show is another question');
  assert.equal(dueForCameraCheck('s1', 1_000_000 + CAMERA_CHECK_EVERY_MS), true);
  assert.deepEqual(await within(20, new Promise(() => {})), { ok: false, reason: 'timeout' });
  assert.deepEqual(await within(20, Promise.reject(new Error('boom'))), { ok: false, reason: 'boom' });
  assert.deepEqual(await within(20, Promise.resolve({ ok: true })), { ok: true });
});

test('a camera being recorded is not mistaken for the show\'s picture', async () => {
  assert.equal(isTrackEgress({ request: { case: 'track' } }), true);
  assert.equal(isComposite({ request: { case: 'track' } }), false);
  assert.equal(isComposite({ egressId: 'EG_1' }), true, 'anything that does not say it is one track counts, as before');
  const env = { ...LK, EGRESS_TEMPLATE_BASE_URL: 'https://loudentify.app/' };
  const calls = [];
  const client = {
    async listEgress(q) { calls.push(['list', q]); return [{ egressId: 'EG_cam1', request: { case: 'track', value: { trackId: 'TR_own' } } }]; },
    async startRoomCompositeEgress(room) { calls.push(['start', room]); return { egressId: 'EG_show' }; },
  };
  const eg = new LiveKitEgress({ env, clientFactory: () => client });
  assert.equal(await eg.running('show-1'), false, 'cameras recording, and no picture: the picture is not running');
  const started = await eg.start({ room: 'show-1', targets: [{ broadcastId: 'b', ingestUrl: 'rtmp://x/live', streamKey: 'k' }] });
  assert.deepEqual([started.ok, started.alreadyActive, started.egressId], [true, undefined, 'EG_show'], 'so it is started');
});

test('wired where a performance starts and ends, on the heartbeat and at the end of the show; the table stays closed and refuses sound', () => {
  const go = read('app/api/artist/shows/[id]/go-live/route.js');
  assert.ok(!go.includes('keepCameraRecordings'), 'nothing is recorded from the start of the show: only from the start of a performance');
  const prog = read('app/api/artist/shows/[id]/program/route.js');
  assert.match(prog, /if \(cameraRecordingsOn\(\)\.on\) await within\(CAMERA_RECORDINGS_TIMEOUT_MS, \(async \(\) => keepCameraRecordings\(admin, \{ show, performance: perf\.n, trainingAllowed: await trainingAllowedFor\(admin, show\.artist_id\), ensureSession \}\)\)\(\)\);/, 'Perform starts them');
  assert.match(prog, /await endPerformance\(admin, \{ show, n: perf\.n, until: perf\.until, by: who \}\);\n\s+await within\(CAMERA_RECORDINGS_TIMEOUT_MS, finishCameraRecordings\(admin, \{ show \}\)\);/, 'End performance stops them');
  const tick = read('app/api/artist/shows/[id]/tick/route.js');
  assert.match(tick, /if \(show\.actual_started_at && !show\.actual_ended_at && cameraRecordingsOn\(\)\.on && dueForCameraCheck\(show\.id\)\)/, 'switched off, the heartbeat does not even look up consent');
  assert.match(tick, /const kept = program\.perf\.on\n\s+\? await within\(CAMERA_RECORDINGS_TIMEOUT_MS, \(async \(\) => keepCameraRecordings\(admin, \{ show, performance: program\.perf\.n,/, 'kept in step during a performance');
  assert.match(tick, /: \{ \.\.\.\(await within\(CAMERA_RECORDINGS_TIMEOUT_MS, finishCameraRecordings\(admin, \{ show \}\)\)\), ok: false, reason: 'not_performing' \};/, 'and stopped between them');
  assert.match(read('app/api/artist/shows/[id]/end/route.js'), /await within\(CAMERA_RECORDINGS_TIMEOUT_MS, finishCameraRecordings\(admin, \{ show \}\)\);/);
  const sql = read('supabase/migrations/20261220120000_director_audio_and_camera_recordings.sql');
  assert.match(sql, /has_audio\s+boolean not null default false check \(has_audio = false\)/);
  assert.match(sql, /egress_id\s+text not null unique/);
  assert.match(sql, /alter table director_camera_recordings\s+enable row level security;/);
  assert.match(sql, /revoke all on director_audio, director_camera_recordings from anon, authenticated;/);
  assert.match(read('supabase/migrations/20261220140000_director_performances.sql'), /alter table director_camera_recordings\s+add column if not exists performance integer;/);
});

test('consent: no record is yes, and the newest record is the answer', async () => {
  const { trainingAllowedFor } = await import('../lib/pipeline/cameraRecordings.js');
  assert.equal(await trainingAllowedFor(fakeAdmin(), 'a'), true);
  assert.equal(await trainingAllowedFor(fakeAdmin({ consent: false }), 'a'), false);
  assert.equal(await trainingAllowedFor(fakeAdmin({ consent: true }), 'a'), true);
});
