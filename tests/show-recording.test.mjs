// The recording of a show, from the recorder stopping to a row the artist
// can play (lib/pipeline/showRecording.js).
//
// Korey, 23 Dec 2026: "i have upgraded live kit. Can you now implement
// the playback and recording?"
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isShowRecording, recordingPathOf, readRecorder, rowIsReady, reconcileShowRecording, recordingLine, UPLOAD_GRACE_MS, RECORDING_STATES, RECORDING_POLL_MS, RECORDING_POLL_FOR_MS } from '../lib/pipeline/showRecording.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const T0 = Date.parse('2026-12-23T20:00:00Z');
const NS = (ms) => BigInt(ms) * 1000000n;
const SHOW = { id: 'd1111111-1111-4111-8111-111111111111', room_name: 'show-r', artist_id: 'artist-1', title: 'Friday set', actual_started_at: new Date(T0).toISOString(), actual_ended_at: new Date(T0 + 600_000).toISOString() };
const REAL = { EGRESS_MODE: 'livekit', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', LIVEKIT_URL: 'wss://lk.example', LIVEKIT_S3_BUCKET: 'recordings' };
const FILE = 'recordings/show-r-1798056000000.mp4';

// What LiveKit lists for a room: the show's composite (a stream to the
// viewers and a file), and one export per camera kept for training.
const composite = (over = {}) => ({ egressId: 'EG_show', roomName: 'show-r', status: 3, request: { case: 'roomComposite', value: { fileOutputs: [{ filepath: FILE }] } }, startedAt: NS(T0 + 2000), endedAt: NS(T0 + 601_000), fileResults: [{ filename: FILE, duration: NS(599_000), size: 48_000_000n }], ...over });
const camera = (sid) => ({ egressId: `EG_${sid}`, roomName: 'show-r', status: 3, request: { case: 'track', value: { trackId: sid, output: { case: 'file', value: { filepath: `training/cameras/${SHOW.id}/p1-a-close-${sid}-1` } } } }, endedAt: NS(T0 + 300_000), fileResults: [{ filename: `training/cameras/${SHOW.id}/p1-a-close-${sid}-1.mp4`, duration: NS(200_000), size: 30_000_000n }] });
const streamOnly = { egressId: 'EG_stream', roomName: 'show-r', status: 3, request: { case: 'roomComposite', value: { streamOutputs: [{ urls: ['rtmp://x/live/key'] }] } }, endedAt: NS(T0 + 601_000), fileResults: [] };

/** A stand-in for storage and the three tables the reconcile touches. */
function fakeAdmin({ rows = [], objects = [], consent = null } = {}) {
  const api = { rows: rows.map((r) => ({ ...r })), writes: [], asked: [] };
  api.storage = { from: (bucket) => ({ list: async (dir, opts) => { api.asked.push(['list', bucket, dir, opts.search]); return { data: objects.filter((o) => o.dir === dir).map((o) => ({ name: o.name, metadata: { size: o.size } })), error: null }; } }) };
  api.from = (table) => {
    if (table === 'health_events') { const q = { select: () => q, eq: () => q, in: () => q, limit: async () => ({ data: [], error: null }), insert: async () => ({ error: null }) }; return q; }
    if (table === 'consent_records') { const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: consent == null ? [] : [{ granted: consent }] }) }; return q; }
    assert.equal(table, 'recordings');
    return {
      select() { const f = {}; const q = { eq(k, v) { f[k] = v; return q; }, order() { return q; }, async maybeSingle() { return { data: api.rows.find((r) => Object.entries(f).every(([k, v]) => r[k] === v)) || null }; }, then(res) { res({ data: api.rows.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v)) }); } }; return q; },
      upsert(patch, opts) {
        assert.deepEqual(opts, { onConflict: 'storage_path' });
        let row = api.rows.find((r) => r.storage_path === patch.storage_path);
        if (row) Object.assign(row, patch); else { row = { id: `rec-${api.rows.length + 1}`, title: 'Untitled recording', visibility: 'private', has_video: null, training_allowed: null, ...patch }; api.rows.push(row); }
        api.writes.push(['upsert', patch.storage_path]);
        return { select: () => ({ maybeSingle: async () => ({ data: { id: row.id }, error: null }) }) };
      },
      update(patch) { const f = {}; const q = { eq(k, v) { f[k] = v; return q; }, select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }), then(res) { for (const r of api.rows) if (Object.entries(f).every(([k, v]) => r[k] === v)) Object.assign(r, patch); api.writes.push(['update', patch]); res({ error: null }); } }; return q; },
    };
  };
  return api;
}
// The file check itself is server-only code (lib/egressVerification.js),
// so it is stood in for here, to the same contract: look for the file in
// storage, write the row by its path, and say what was found.
async function verify(admin, info, { bucket, showId, artistId }) {
  const file = info.fileResults[0];
  const [dir, name] = [file.filename.slice(0, file.filename.lastIndexOf('/')), file.filename.slice(file.filename.lastIndexOf('/') + 1)];
  const { data } = await admin.storage.from(bucket).list(dir, { search: name, limit: 100 });
  const match = (data || []).find((o) => o.name === name);
  const checks = { file_present: { pass: Boolean(match), detail: match ? `found in ${bucket}` : 'object not present in the bucket' }, file_size: { pass: Boolean(match) && match.metadata.size >= 50_000 } };
  const up = await admin.from('recordings').upsert({ storage_path: file.filename, egress_id: info.egressId, duration_ms: Math.round(Number(file.duration) / 1e6), size_bytes: match ? match.metadata.size : null, has_video: null, verified_at: 'now', verification: { ok: false, checks }, artist_id: artistId, show_id: showId }, { onConflict: 'storage_path' }).select('id').maybeSingle();
  return { ok: false, checks, recordingId: up.data.id };
}

const lk = (exports) => { const calls = []; return { calls, async listEgress(q) { calls.push(q); return exports; } }; };
const inStorage = [{ dir: 'recordings', name: 'show-r-1798056000000.mp4', size: 48_000_000 }];

test('the show\'s recording is the composed picture written under recordings/, and nothing else in the room is', () => {
  assert.equal(isShowRecording(composite()), true);
  assert.equal(isShowRecording(composite({ fileResults: [], status: 1, endedAt: 0n })), true, 'still running: known by the file it was asked to write');
  assert.equal(isShowRecording(camera('TR_close')), false, 'a camera\'s own file is raw footage kept for training, never something an artist can publish');
  assert.equal(isShowRecording({ ...composite(), request: { case: 'participant', value: {} } }), false);
  assert.equal(isShowRecording(streamOnly), false, 'an export that only streams wrote no file');
  assert.equal(isShowRecording(composite({ fileResults: [{ filename: 'training/cameras/x/y.mp4' }] })), false);
  assert.equal(isShowRecording(null), false);
  assert.equal(recordingPathOf(composite({ fileResults: [{ filename: `https://s3.example/${FILE}` }] })), FILE, 'the key in the bucket, without the address in front');
  assert.equal(recordingPathOf(streamOnly), null);
  assert.deepEqual([...RECORDING_STATES], ['none', 'finalising', 'ready', 'failed']);
});

test('what the recorder says: nothing, still going, finished, or broke', () => {
  assert.deepEqual(readRecorder([]).state, 'none');
  assert.deepEqual(readRecorder([camera('TR_1'), streamOnly]).state, 'none', 'cameras and a stream are not a recording of the show');
  for (const status of [0, 1, 2]) assert.equal(readRecorder([composite({ status, endedAt: 0n, fileResults: [] })]).state, 'finalising');
  const done = readRecorder([camera('TR_1'), composite()]);
  assert.deepEqual([done.state, done.pick.egressId], ['check', 'EG_show']);
  // A recorder restarted in the middle of a show leaves two files: the longest is the show.
  const two = readRecorder([composite({ egressId: 'EG_short', fileResults: [{ filename: 'recordings/show-r-1.mp4', duration: NS(40_000) }] }), composite()]);
  assert.equal(two.pick.egressId, 'EG_show');
  // One finished and another still going: the finished one can be played now.
  assert.equal(readRecorder([composite({ egressId: 'EG_live', status: 1, endedAt: 0n, fileResults: [] }), composite()]).state, 'check');
  const broke = readRecorder([composite({ status: 4, error: 'Start signal not received', fileResults: [] })]);
  assert.deepEqual([broke.state, broke.reason], ['failed', 'Start signal not received']);
  assert.equal(readRecorder([composite({ status: 5, fileResults: [{ filename: FILE, duration: NS(30_000) }] })]).state, 'check', 'one that broke after writing a file is still looked for');
  assert.match(readRecorder([composite({ status: 5, error: '', fileResults: [] })]).reason, /stopped before it wrote a file/);
  // A room of the same name from an earlier show is not this show's recording.
  assert.equal(readRecorder([composite({ startedAt: NS(T0 - 86_400_000) })], T0, { since: T0 - 600_000 }).state, 'none');
  assert.equal(readRecorder([composite()], T0, { since: T0 - 600_000 }).state, 'check');
});

test('a row can be played once its file has been found', () => {
  assert.equal(rowIsReady({ storage_path: FILE, verified_at: 'x', verification: { ok: true, checks: { file_present: { pass: true }, file_size: { pass: true } } } }), true);
  assert.equal(rowIsReady({ storage_path: FILE, verified_at: 'x', verification: { ok: false, checks: { file_present: { pass: true }, file_size: { pass: true }, video_present: { pass: false } } } }), true, 'the guess about video from old telemetry does not hide a file that is there');
  assert.equal(rowIsReady({ storage_path: FILE, verified_at: 'x', verification: { checks: { file_present: { pass: false } } } }), false);
  assert.equal(rowIsReady({ storage_path: FILE, verified_at: 'x' }), true, 'a row written by the stand-in recorder at the end of the show');
  assert.equal(rowIsReady({ storage_path: FILE, verified_at: null }), false);
  assert.equal(rowIsReady(null), false);
});

test('the recorder finished and the file is in storage: a private row named for the show, ready to play', async () => {
  const admin = fakeAdmin({ objects: inStorage, consent: true }); const client = lk([camera('TR_close'), streamOnly, composite()]);
  const r = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: T0 + 640_000 });
  assert.deepEqual([r.state, r.reason, r.recording.duration_ms, r.recording.visibility], ['ready', null, 599_000, 'private']);
  assert.deepEqual(client.calls, [{ roomName: 'show-r' }]);
  assert.equal(admin.rows.length, 1, 'one row: the camera\'s file did not become a recording');
  const row = admin.rows[0];
  assert.deepEqual([row.storage_path, row.show_id, row.artist_id, row.egress_id, row.size_bytes, row.title, row.has_video, row.training_allowed, row.visibility], [FILE, SHOW.id, 'artist-1', 'EG_show', 48_000_000, 'Friday set', true, true, 'private']);
  assert.deepEqual(admin.asked[0], ['list', 'recordings', 'recordings', 'show-r-1798056000000.mp4']);
  // Asked again: answered from the row, and LiveKit is not asked.
  const again = await reconcileShowRecording(admin, { show: SHOW, env: REAL, verify, client, now: T0 + 650_000 });
  assert.deepEqual([again.state, again.recording.id, client.calls.length], ['ready', row.id, 1]);
  // The webhook got there first (it writes the same row): nothing is asked of LiveKit at all.
  const first = lk([composite()]);
  assert.equal((await reconcileShowRecording(fakeAdmin({ rows: [{ id: 'rec-w', show_id: SHOW.id, storage_path: FILE, visibility: 'public', duration_ms: 599_000, verified_at: 'x', verification: { checks: { file_present: { pass: true }, file_size: { pass: true } } } }] }), { show: SHOW, env: REAL, verify, client: first })).recording.visibility, 'public');
  assert.equal(first.calls.length, 0);
});

test('still being saved: the recorder is running, or it finished and the upload has not landed', async () => {
  const running = await reconcileShowRecording(fakeAdmin(), { show: SHOW, env: REAL, verify, client: lk([composite({ status: 2, endedAt: 0n, fileResults: [] })]), now: T0 + 605_000 });
  assert.deepEqual([running.state, running.recording], ['finalising', null]);
  const uploading = fakeAdmin();
  const up = await reconcileShowRecording(uploading, { show: SHOW, env: REAL, verify, client: lk([composite()]), now: T0 + 601_000 + UPLOAD_GRACE_MS - 1000 });
  assert.deepEqual([up.state, up.reason], ['finalising', 'The recording is being uploaded.']);
  assert.equal(rowIsReady(uploading.rows[0]), false, 'a row whose file was not found is not offered to play');
  // Long after, it is not coming.
  const late = await reconcileShowRecording(fakeAdmin(), { show: SHOW, env: REAL, verify, client: lk([composite()]), now: T0 + 601_000 + UPLOAD_GRACE_MS + 1000 });
  assert.deepEqual([late.state, late.reason], ['failed', 'object not present in the bucket']);
  // And the file arriving later still turns it ready: the same row, found this time.
  const landed = await reconcileShowRecording(Object.assign(uploading, { storage: fakeAdmin({ objects: inStorage }).storage }), { show: SHOW, env: REAL, verify, client: lk([composite()]), now: T0 + 700_000 });
  assert.deepEqual([landed.state, uploading.rows.length], ['ready', 1]);
  // A show that is still live.
  assert.equal((await reconcileShowRecording(fakeAdmin(), { show: { ...SHOW, actual_ended_at: null }, env: REAL, verify, client: lk([]) })).state, 'finalising');
});

test('not recorded, and a recorder that cannot be reached', async () => {
  const noRecorder = lk([composite()]);
  assert.deepEqual(await reconcileShowRecording(fakeAdmin(), { show: SHOW, env: { EGRESS_MODE: 'fake' } }), { state: 'none', reason: 'This show was not recorded.', recording: null }, 'the stand-in recorder writes its row at the end of the show or not at all');
  assert.equal((await reconcileShowRecording(fakeAdmin(), { show: SHOW, env: REAL, verify, client: lk([camera('TR_1')]) })).state, 'none');
  assert.equal((await reconcileShowRecording(fakeAdmin(), { show: { ...SHOW, room_name: null }, env: REAL, verify, client: noRecorder })).state, 'none');
  assert.equal((await reconcileShowRecording(fakeAdmin(), { show: { ...SHOW, actual_started_at: null }, env: REAL, verify, client: noRecorder })).state, 'none');
  assert.equal(noRecorder.calls.length, 0);
  const down = { async listEgress() { throw new Error('503 from LiveKit'); } };
  assert.deepEqual(await reconcileShowRecording(fakeAdmin(), { show: SHOW, env: REAL, verify, client: down }), { state: 'finalising', reason: '503 from LiveKit', recording: null }, 'never thrown: the page asks again');
  assert.equal((await reconcileShowRecording(null, { show: SHOW })).state, 'none');
});

test('the words for each state are plain, and the screens ask for long enough', () => {
  assert.equal(recordingLine('ready'), 'Recording ready');
  assert.match(recordingLine('finalising'), /^The recording is being saved\. This usually takes under a minute\.$/);
  assert.match(recordingLine('finalising', { waitedMs: 4 * 60_000 }), /You can leave this page/);
  assert.equal(recordingLine('failed', { reason: 'Start signal not received' }), 'The recording could not be saved. What the recorder said: Start signal not received');
  assert.equal(recordingLine('none'), 'This show was not recorded.');
  assert.ok(RECORDING_POLL_MS >= 3000 && RECORDING_POLL_FOR_MS >= UPLOAD_GRACE_MS, 'the page keeps asking past the point the server gives up on the upload');
});

test('wired: the route is the artist\'s own, both post-show screens ask it, and no other path makes a camera file a recording', () => {
  const route = read('app/api/artist/shows/[id]/recording/route.js');
  assert.ok(route.includes('const auth = await verifyArtistAuth(request);'));
  assert.ok(route.includes('const o = await loadOwnedShow(admin, params.id, auth.user.id);'));
  assert.ok(route.includes('const r = await reconcileShowRecording(admin, { show: o.show });'));
  assert.ok(!/signedUrl|createSignedUrl|storage_path/.test(route), 'it hands out no way to the file');
  const card = read('components/artist/ShowRecording.jsx');
  assert.ok(card.includes('api(`/api/artist/shows/${showId}/recording`, { accessToken })'));
  assert.ok(card.includes('api(`/api/recordings/${rec.id}/url`, { accessToken })'), 'playing goes through the route with its own check');
  for (const id of ['recording-card', 'recording-line', 'recording-watch', 'recording-player', 'vis-${v}']) assert.ok(card.includes(id), id);
  assert.ok(read('components/artist/PostShowScreen.jsx').includes('<ShowRecording showId={showId} title={show.title} accessToken={accessToken} onReady={(r) => setRec(r)} />'));
  const phone = read('native/app/artist/post-show/[id].js');
  assert.ok(phone.includes('api(`/api/artist/shows/${id}/recording`, { accessToken })'));
  assert.ok(phone.includes('router.push(`/recording/${recording.id}`)'));
  assert.ok(phone.includes("from '@loud/lib/pipeline/recordingWords.js'"), 'the same words as the website, with no server code pulled into the app');
  assert.ok(!/livekit-server-sdk/.test(read('lib/pipeline/recordingWords.js')));
  assert.ok(read('app/api/egress/webhook/route.js').includes("if (!isShowRecording(info)) {"));
  // Playback for a viewer who arrives after the show: only a public recording, named by its id.
  const viewer = read('app/api/viewer/show/[id]/route.js');
  assert.ok(viewer.includes("if (show.derived_state === 'ended') {"));
  assert.ok(viewer.includes(".eq('show_id', show.id).eq('visibility', 'public').not('verified_at', 'is', null)"));
  assert.ok(viewer.includes('replay = { id: recs[0].id, duration_ms: recs[0].duration_ms ?? null };'));
  assert.ok(read('components/viewer/ShowScreen.jsx').includes('href={`/watch/${payload.replay.id}`} data-testid="end-card-replay"'));
  assert.ok(read('native/app/show/[id].js').includes('router.push(`/recording/${p.replay.id}`)'));
  assert.ok(read('app/api/egress/verify/route.js').includes('for (const info of all.filter(isShowRecording)) {'));
});
