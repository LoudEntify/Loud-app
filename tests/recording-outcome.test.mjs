// Stopped is not saved. What the recorder says became of a file is what
// the screens and the training rows say (lib/pipeline/showRecording.js,
// lib/pipeline/cameraRecordings.js, lib/pipeline/recordingWords.js).
//
// Staging, 24 Dec 2026, the first show on the paid LiveKit plan (show
// fa369ba1, room show-cb556c50, six and a half minutes). What happened:
//   - the show's recording ran for 387,019 ms and its upload was refused:
//     LiveKit said "S3 upload failed: 413 EntityTooLarge" and reported a
//     file of 0 bytes. The storage plan refuses any file over 50 MB;
//   - the post-show screen said "object not present in the bucket", and
//     checked the bucket again every five seconds for twelve minutes;
//   - five camera recordings were each marked 'complete' as they were
//     asked to stop, and none of the five files reached storage.
// Each test below is one of those, as it should have gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reconcileShowRecording, recorderErrorOnRow, readRecorder, UPLOAD_GRACE_MS } from '../lib/pipeline/showRecording.js';
import { recordingLine, recorderCause } from '../lib/pipeline/recordingWords.js';
import { cameraOutcome, reconcileCameraRecordings, recordCameraOutcome, CAMERA_OUTCOME_GIVE_UP_MS } from '../lib/pipeline/cameraRecordings.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const T0 = Date.parse('2026-12-24T00:51:05Z');
const END = T0 + 393_000;
const NS = (ms) => BigInt(ms) * 1000000n;
const SHOW = { id: 'fa369ba1-38e9-4f28-ae2a-9d429ca3a338', room_name: 'show-cb556c50', artist_id: 'artist-1', title: 'First real show', actual_started_at: new Date(T0).toISOString(), actual_ended_at: new Date(END).toISOString() };
const REAL = { EGRESS_MODE: 'livekit', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', LIVEKIT_URL: 'wss://lk.example', LIVEKIT_S3_BUCKET: 'recordings' };
const FILE = 'recordings/show-cb556c50-1798073467154.mp4';
const TOO_BIG = 'S3 upload failed: 413 EntityTooLarge';

// LiveKit's record of that show's recording: finished, with an error and an empty file.
const refused = (over = {}) => ({ egressId: 'EG_VUwyyUW7ieeJ', roomName: SHOW.room_name, status: 3, error: TOO_BIG, request: { case: 'roomComposite', value: { fileOutputs: [{ filepath: FILE }] } }, startedAt: NS(T0 + 2000), endedAt: NS(END + 7000), fileResults: [{ filename: FILE, duration: NS(387_019), size: 0n }], ...over });
const cam = (id, sid, over = {}) => ({ egressId: id, roomName: SHOW.room_name, status: 3, error: '', request: { case: 'track', value: { trackId: sid, output: { case: 'file', value: { filepath: `training/cameras/${SHOW.id}/p1-a-close-${sid}-1` } } } }, startedAt: NS(T0 + 115_000), endedAt: NS(T0 + 319_000), fileResults: [{ filename: `training/cameras/${SHOW.id}/p1-a-close-${sid}-1.mp4`, duration: NS(204_000), size: 31_500_000n }], ...over });

/** The `recordings` table and the bucket, as far as the reconcile touches them. */
function showAdmin({ rows = [] } = {}) {
  const api = { rows: rows.map((r) => ({ ...r })), verified: 0 };
  api.from = (table) => {
    assert.equal(table, 'recordings');
    return {
      select() { const f = {}; const q = { eq(k, v) { f[k] = v; return q; }, order() { return q; }, async maybeSingle() { return { data: api.rows.find((r) => Object.entries(f).every(([k, v]) => r[k] === v)) || null }; }, then(res) { res({ data: api.rows.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v)) }); } }; return q; },
    };
  };
  return api;
}
/** The file check, to the contract of lib/egressVerification.js: it writes the row by its path with every check, the recorder's own error among them. */
async function verify(admin, info, { showId }) {
  admin.verified += 1;
  const file = info.fileResults[0];
  const checks = { egress_ok: { pass: !info.error, detail: info.error || 'no error reported by LiveKit' }, file_present: { pass: false, detail: 'object not present in the bucket' }, file_size: { pass: false, value: 0 } };
  let row = admin.rows.find((r) => r.storage_path === file.filename);
  if (!row) { row = { id: `rec-${admin.rows.length + 1}`, show_id: showId, storage_path: file.filename, visibility: 'private' }; admin.rows.push(row); }
  Object.assign(row, { duration_ms: Math.round(Number(file.duration) / 1e6), verified_at: 'now', verification: { ok: false, checks } });
  return { ok: false, checks, recordingId: row.id };
}
const lk = (exports) => { const calls = []; return { calls, async listEgress(q) { calls.push(q); return exports; }, egress: { async listEgress(q) { calls.push(q); return exports; } } }; };

/** director_camera_recordings, with the filters the outcome check uses. */
function camAdmin(rows) {
  const api = { rows: rows.map((r) => ({ checked_at: null, size_bytes: null, error: null, ...r })), reads: 0 };
  const match = (f, nulls) => (r) => Object.entries(f).every(([k, v]) => r[k] === v) && nulls.every((k) => r[k] == null);
  api.from = (table) => {
    assert.equal(table, 'director_camera_recordings');
    return {
      select() { const f = {}; const nulls = []; const q = { eq(k, v) { f[k] = v; return q; }, is(k, v) { assert.equal(v, null); nulls.push(k); return q; }, then(res) { api.reads += 1; res({ data: api.rows.filter(match(f, nulls)).map((r) => ({ ...r })), error: null }); } }; return q; },
      update(patch) {
        const f = {}; const nulls = [];
        const run = () => { const hit = api.rows.filter(match(f, nulls)); for (const r of hit) Object.assign(r, patch); return hit; };
        const q = { eq(k, v) { f[k] = v; return q; }, is(k, v) { assert.equal(v, null); nulls.push(k); return q; }, select: () => ({ then(res) { res({ data: run().map((r) => ({ egress_id: r.egress_id })), error: null }); } }), then(res) { run(); res({ error: null }); } };
        return q;
      },
    };
  };
  return api;
}
const camRow = (id, over = {}) => ({ session_id: SHOW.id, egress_id: id, status: 'complete', object_path: `training/cameras/${SHOW.id}/p1-a-close-x-1`, started_at: new Date(T0 + 115_000).toISOString(), ...over });

test('the show\'s recording: the recorder\'s own error is the reason, said at once, and nobody looks for the file again', async () => {
  const admin = showAdmin(); const client = lk([refused()]);
  // Eight seconds after End show: no five-minute wait for an upload the recorder has already said failed.
  const first = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 8000 });
  assert.deepEqual(first, { state: 'failed', reason: TOO_BIG, recording: null }, 'not "object not present in the bucket", which is what follows from it');
  assert.equal(admin.verified, 1);
  assert.equal(recorderErrorOnRow(admin.rows[0]), TOO_BIG, 'written on the row');
  // The page asks again five seconds later: same answer, and the bucket is not checked a second time (24 Dec: 65 checks for one show).
  const again = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 13_000 });
  assert.deepEqual([again.state, again.reason, admin.verified], ['failed', TOO_BIG, 1]);
  // Opened the next day: answered from the row. LiveKit is not asked at all.
  const calls = client.calls.length;
  const nextDay = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 86_400_000 });
  assert.deepEqual([nextDay.state, nextDay.reason, client.calls.length, admin.verified], ['failed', TOO_BIG, calls, 1]);
});

test('a recorder that was restarted: one upload refused does not hide the other, still at work or already saved', async () => {
  // The first recorder's upload was refused; a second one for the same show is still uploading.
  const second = refused({ egressId: 'EG_second', status: 2, error: '', endedAt: 0n, fileResults: [] });
  const admin = showAdmin(); const client = lk([refused(), second]);
  assert.equal(readRecorder([refused(), second]).running, true);
  const wait = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 8000 });
  assert.deepEqual([wait.state, wait.reason], ['finalising', 'The recording is being uploaded.']);
  assert.equal((await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 13_000 })).state, 'finalising');
  assert.equal(admin.verified, 1, 'the refused one is still checked only once');
  // A playable row beside a refused one: the playable one is the answer, long after.
  const both = showAdmin({ rows: [
    { id: 'rec-bad', show_id: SHOW.id, storage_path: FILE, duration_ms: 387_019, verified_at: 'x', verification: { checks: { egress_ok: { pass: false, detail: TOO_BIG }, file_present: { pass: false }, file_size: { pass: false } } } },
    { id: 'rec-ok', show_id: SHOW.id, storage_path: 'recordings/show-cb556c50-2.mp4', duration_ms: 90_000, visibility: 'private', verified_at: 'x', verification: { checks: { egress_ok: { pass: true }, file_present: { pass: true }, file_size: { pass: true } } } },
  ] });
  const r = await reconcileShowRecording(both, { show: SHOW, env: REAL, verify, client: lk([]), now: END + 86_400_000 });
  assert.deepEqual([r.state, r.recording.id], ['ready', 'rec-ok']);
});

test('a file that is only late, with no error from the recorder, is still waited for and still looked for', async () => {
  const late = refused({ error: '', fileResults: [{ filename: FILE, duration: NS(387_019), size: 210_000_000n }] });
  const admin = showAdmin(); const client = lk([late]);
  assert.equal((await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 8000 })).state, 'finalising');
  assert.equal(recorderErrorOnRow(admin.rows[0]), null);
  const gone = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: END + 7000 + UPLOAD_GRACE_MS + 1000 });
  assert.deepEqual([gone.state, gone.reason], ['failed', 'object not present in the bucket']);
  assert.equal(admin.verified, 2, 'looked for each time: it may yet arrive');
});

test('the words: too big for the storage, said plainly, with the recorder\'s own words kept', () => {
  assert.equal(recorderCause(TOO_BIG), 'too_big');
  assert.equal(recorderCause('The object exceeded the maximum allowed size'), 'too_big');
  assert.equal(recorderCause('S3 upload failed: 403 AccessDenied'), 'storage_refused');
  assert.equal(recorderCause('S3 upload failed: NoSuchBucket'), 'no_storage');
  assert.equal(recorderCause('Start signal not received'), null);
  assert.equal(recorderCause('object not present in the bucket'), null);
  assert.equal(recorderCause(null), null);
  assert.equal(recordingLine('failed', { reason: TOO_BIG }), 'The recording could not be saved. It was too big for the storage it is kept in, which refuses a file of that size. Nothing was wrong with your show or your devices. What the recorder said: S3 upload failed: 413 EntityTooLarge');
  assert.equal(recordingLine('failed', { reason: 'Start signal not received' }), 'The recording could not be saved. What the recorder said: Start signal not received', 'a reason that is not understood is passed on as it is');
  assert.equal(recordingLine('failed'), 'The recording could not be saved.');
});

test('what became of one camera\'s file: nothing yet, saved, or not', () => {
  for (const status of [0, 1, 2]) assert.equal(cameraOutcome(cam('EG_1', 'TR_1', { status, endedAt: 0n, fileResults: [] })), null, 'still stopping or uploading: no answer yet');
  assert.equal(cameraOutcome(null), null);
  assert.deepEqual(cameraOutcome(cam('EG_1', 'TR_1')), { status: 'complete', size_bytes: 31_500_000, error: null, object_path: `training/cameras/${SHOW.id}/p1-a-close-TR_1-1.mp4`, ended_at: new Date(T0 + 319_000).toISOString() }, 'with the name LiveKit gave the file, extension and all');
  // "Complete" with an error and an empty file is how a refused upload looked on 24 Dec.
  const no = cameraOutcome(cam('EG_1', 'TR_1', { error: TOO_BIG, fileResults: [{ filename: 'x', size: 0n }] }));
  assert.deepEqual([no.status, no.error, no.size_bytes], ['failed', TOO_BIG, null]);
  assert.deepEqual([cameraOutcome(cam('EG_1', 'TR_1', { fileResults: [] })).status, cameraOutcome(cam('EG_1', 'TR_1', { fileResults: [] })).error], ['failed', 'The recorder finished and reported no file.']);
  assert.deepEqual([cameraOutcome(cam('EG_1', 'TR_1', { status: 4, fileResults: [] })).status, cameraOutcome(cam('EG_1', 'TR_1', { status: 5, fileResults: [] })).error], ['failed', 'The recorder stopped with no reason given.']);
  assert.equal(cameraOutcome(cam('EG_1', 'TR_1', { fileResults: [{ filename: 'https://s3.example/training/cameras/s/f.webm', size: 9n }] })).object_path, 'training/cameras/s/f.webm');
});

test('24 Dec: five camera rows said complete and no file was saved. Now each row says what happened', async () => {
  const ids = ['EG_a', 'EG_b', 'EG_c', 'EG_d', 'EG_e'];
  const admin = camAdmin(ids.map((id) => camRow(id)));
  const client = lk([refused(), ...ids.map((id, i) => cam(id, `TR_${i}`, { error: TOO_BIG, fileResults: [{ filename: '', size: 0n }] }))]);
  const r = await reconcileCameraRecordings(admin, { show: SHOW, env: REAL, clients: client, now: END + 60_000 });
  assert.deepEqual(r, { ok: true, checked: 5, complete: 0, failed: 5, waiting: 0, lastError: TOO_BIG });
  for (const row of admin.rows) assert.deepEqual([row.status, row.error, row.size_bytes, row.checked_at], ['failed', TOO_BIG, null, new Date(END + 60_000).toISOString()]);
  assert.deepEqual(client.calls, [{ roomName: SHOW.room_name }]);
  // Asked again: every row has its answer, so LiveKit is not asked.
  assert.deepEqual(await reconcileCameraRecordings(admin, { show: SHOW, env: REAL, clients: client, now: END + 65_000 }), { ok: true, checked: 0, complete: 0, failed: 0, waiting: 0 });
  assert.equal(client.calls.length, 1);
});

test('a mix: saved files get their size and name, one still uploading is waited for, one being recorded is left alone', async () => {
  const admin = camAdmin([camRow('EG_ok'), camRow('EG_up'), camRow('EG_live', { status: 'recording' }), camRow('EG_gone'), camRow('EG_lost', { started_at: new Date(T0 - CAMERA_OUTCOME_GIVE_UP_MS - 1000).toISOString() })]);
  const list = [cam('EG_ok', 'TR_ok'), cam('EG_up', 'TR_up', { status: 2, endedAt: 0n, fileResults: [] }), cam('EG_live', 'TR_live', { status: 1, endedAt: 0n, fileResults: [] })];
  const r = await reconcileCameraRecordings(admin, { show: SHOW, env: REAL, exports: list, now: T0 });
  assert.deepEqual(r, { ok: true, checked: 2, complete: 1, failed: 1, waiting: 2, lastError: 'LiveKit has no record of this recording.' });
  const by = Object.fromEntries(admin.rows.map((x) => [x.egress_id, x]));
  assert.deepEqual([by.EG_ok.status, by.EG_ok.size_bytes, by.EG_ok.object_path, Boolean(by.EG_ok.checked_at)], ['complete', 31_500_000, `training/cameras/${SHOW.id}/p1-a-close-TR_ok-1.mp4`, true]);
  assert.deepEqual([by.EG_up.checked_at, by.EG_gone.checked_at], [null, null], 'no answer yet, and one LiveKit does not list is given time before it is written off');
  assert.deepEqual([by.EG_live.status, by.EG_live.checked_at], ['recording', null]);
  assert.deepEqual([by.EG_lost.status, by.EG_lost.error], ['failed', 'LiveKit has no record of this recording.']);
  // Nothing to ask LiveKit with, and rows waiting: said, not thrown.
  assert.deepEqual(await reconcileCameraRecordings(camAdmin([camRow('EG_x')]), { show: SHOW, env: {} }), { ok: false, checked: 0, complete: 0, failed: 0, waiting: 1, reason: 'no_livekit' });
  const down = { egress: { async listEgress() { throw new Error('503 from LiveKit'); } } };
  assert.deepEqual(await reconcileCameraRecordings(camAdmin([camRow('EG_x')]), { show: SHOW, env: REAL, clients: down }), { ok: false, reason: '503 from LiveKit' });
  assert.deepEqual(await reconcileCameraRecordings(null, { show: SHOW }), { ok: false, reason: 'no_show' });
});

test('the webhook\'s way in: one finished camera file, written once, and never the show\'s recording', async () => {
  const admin = camAdmin([camRow('EG_ok')]);
  assert.deepEqual(await recordCameraOutcome(admin, cam('EG_ok', 'TR_ok'), END), { ok: true, written: true, status: 'complete' });
  assert.equal(admin.rows[0].size_bytes, 31_500_000);
  assert.deepEqual(await recordCameraOutcome(admin, cam('EG_ok', 'TR_ok', { error: TOO_BIG }), END + 1), { ok: true, written: false, status: 'failed' }, 'a redelivered event does not rewrite an answer');
  assert.equal(admin.rows[0].status, 'complete');
  assert.deepEqual(await recordCameraOutcome(admin, refused(), END), { ok: true, written: false }, 'the show\'s own recording is not a camera row');
  assert.deepEqual(await recordCameraOutcome(admin, cam('EG_none', 'TR_n'), END), { ok: true, written: false, status: 'complete' }, 'an export with no row writes nothing');
});

test('wired: the post-show question writes both answers, the screens keep asking while a camera file uploads, and the table has its three columns', () => {
  const route = read('app/api/artist/shows/[id]/recording/route.js');
  assert.ok(route.includes('const cams = o.show.actual_ended_at ? await within(CAMERA_RECORDINGS_TIMEOUT_MS, reconcileCameraRecordings(admin, { show: o.show })) : null;'), 'never waited on for longer than the heartbeat would');
  assert.ok(route.includes("cause: r.state === 'failed' && !storageLine ? recorderCause(r.reason) : null"), 'and no cause is read from a refusal by another project (tests/recorder-storage.test.mjs)');
  assert.ok(route.includes('pending: Number(cams?.waiting) > 0'));
  assert.ok(!/error:\s*cams|cams\.lastError|cams\.reason/.test(route), 'what became of a training file is not the artist\'s to read');
  const card = read('components/artist/ShowRecording.jsx');
  assert.ok(card.includes('if (!r.data.pending) return;') && card.includes("r.data.state !== 'finalising' && !r.data.pending"));
  const phone = read('native/app/artist/post-show/[id].js');
  assert.ok(phone.includes('if (!r.data.pending) return;') && phone.includes("r.data.state !== 'finalising' && !r.data.pending"));
  const hook = read('app/api/egress/webhook/route.js');
  assert.ok(hook.includes('if (isTrackEgress(info)) {') && hook.includes('const cam = await recordCameraOutcome(admin, info);'));
  assert.ok(hook.indexOf('recordCameraOutcome(admin, info)') < hook.indexOf('verifyEgressResult(admin'), 'a camera file is dealt with before, and instead of, the show\'s recording check');
  const sql = read('supabase/migrations/20261224090000_camera_recording_outcome.sql');
  for (const col of ['checked_at timestamptz', 'size_bytes bigint', 'error text']) assert.ok(sql.includes(`add column if not exists ${col}`), col);
  assert.ok(!/create policy|grant /i.test(sql), 'the table stays closed: no policy and no grant');
  assert.ok(sql.trim().endsWith("notify pgrst, 'reload schema';"));
  const back = read('supabase/rollbacks/20261224090000_camera_recording_outcome.sql');
  for (const col of ['checked_at', 'size_bytes', 'error']) assert.ok(back.includes(`drop column if exists ${col}`), col);
});
