// The recorder's storage against the site's own project
// (lib/pipeline/recorderStorage.js).
//
// Staging, 24 Dec 2026. Two shows ended with "S3 upload failed: 413
// EntityTooLarge": one at 00:57 on the Free plan, one at 16:02 after
// the plan was Pro and the file size limit had been saved as 20 GB at
// 15:50. The staging project's storage logs for both uploads hold no
// request from LiveKit at all, and no file from LiveKit has ever been
// written there. The recorder's storage variables were set for the
// pilot and never checked. This is the check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { supabaseRefOf, recorderStorage, recorderStorageUsable, recorderStorageNote, recorderStorageLine, siteSupabaseUrl } from '../lib/pipeline/recorderStorage.js';
import { fileOutputFor } from '../lib/pipeline/livekitEgress.js';
import { cameraRecordingsOn } from '../lib/pipeline/cameraRecordings.js';
import { recordingLine } from '../lib/pipeline/recordingWords.js';
import { reconcileShowRecording } from '../lib/pipeline/showRecording.js';
import { freshFetch } from '../lib/freshFetch.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const SITE = 'htepkxumrwtpbkahdric';
const ELSEWHERE = 'abcdefghijklmnopqrst';
const keys = { LIVEKIT_S3_ACCESS_KEY: 'AK', LIVEKIT_S3_SECRET: 'not-a-real-secret', LIVEKIT_S3_REGION: 'eu-west-2', LIVEKIT_S3_BUCKET: 'recordings' };
const site = { NEXT_PUBLIC_SUPABASE_URL: `https://${SITE}.supabase.co` };
const lk = { EGRESS_MODE: 'livekit', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', LIVEKIT_URL: 'wss://lk.example' };
const at = (ref, host = 'supabase.co') => ({ ...site, ...keys, LIVEKIT_S3_ENDPOINT: `https://${ref}.${host}/storage/v1/s3` });

test('a Supabase address gives its project, in either of the two forms Supabase hands out, and nothing else does', () => {
  assert.equal(supabaseRefOf(`https://${SITE}.supabase.co/storage/v1/s3`), SITE);
  assert.equal(supabaseRefOf(`https://${SITE}.storage.supabase.co/storage/v1/s3/`), SITE);
  assert.equal(supabaseRefOf(`${SITE}.supabase.co`), SITE, 'with no scheme');
  assert.equal(supabaseRefOf(`https://${SITE.toUpperCase()}.supabase.co`), SITE);
  for (const not of ['https://s3.eu-west-2.amazonaws.com', 'https://acc.r2.cloudflarestorage.com', 'https://supabase.co', 'https://evil.example/htepkxumrwtpbkahdric.supabase.co', `https://${SITE}.supabase.co.evil.example`, '', null, undefined, 'not a url at all']) assert.equal(supabaseRefOf(not), null, String(not));
});

test('the five cases', () => {
  assert.equal(recorderStorage({ ...site }).state, 'unset');
  assert.equal(recorderStorage({ ...at(SITE), LIVEKIT_S3_BUCKET: '' }).state, 'unset', 'one variable missing is unset');
  assert.deepEqual(recorderStorage(at(SITE)), { state: 'same', recorderRef: SITE, siteRef: SITE, host: `${SITE}.supabase.co`, bucket: 'recordings' });
  assert.equal(recorderStorage(at(SITE, 'storage.supabase.co')).state, 'same', 'the direct storage host is the same project');
  assert.deepEqual(recorderStorage(at(ELSEWHERE)), { state: 'other_project', recorderRef: ELSEWHERE, siteRef: SITE, host: `${ELSEWHERE}.supabase.co`, bucket: 'recordings' });
  assert.equal(recorderStorage({ ...site, ...keys, LIVEKIT_S3_ENDPOINT: 'https://s3.eu-west-2.amazonaws.com' }).state, 'not_supabase');
  assert.equal(recorderStorage({ ...keys, LIVEKIT_S3_ENDPOINT: `https://${SITE}.supabase.co/storage/v1/s3` }).state, 'unknown_site');
  assert.equal(recorderStorage({ SUPABASE_URL: `https://${SITE}.supabase.co`, ...keys, LIVEKIT_S3_ENDPOINT: `https://${SITE}.supabase.co/storage/v1/s3` }).state, 'same');
});

test('only another Supabase project is refused; every other case is left as it was', () => {
  assert.equal(recorderStorageUsable(at(ELSEWHERE)), false);
  for (const env of [at(SITE), { ...site }, { ...site, ...keys, LIVEKIT_S3_ENDPOINT: 'https://s3.eu-west-2.amazonaws.com' }, { ...keys, LIVEKIT_S3_ENDPOINT: `https://${SITE}.supabase.co` }]) assert.equal(recorderStorageUsable(env), true);
});

test('the recorder is not handed storage in another project: the show\'s file and each camera\'s file', () => {
  assert.equal(fileOutputFor('show-83a3c6f2', at(ELSEWHERE)), null, 'no file output, so the stream to viewers runs and nothing is sent elsewhere');
  const ok = fileOutputFor('show-83a3c6f2', at(SITE));
  assert.ok(ok && /^recordings\/show-83a3c6f2-\d+\.mp4$/.test(ok.filepath));
  assert.equal(ok.output.value.endpoint, `https://${SITE}.supabase.co/storage/v1/s3`);
  assert.deepEqual(cameraRecordingsOn({ ...lk, ...at(ELSEWHERE) }), { on: false, reason: 'storage_elsewhere' });
  assert.deepEqual(cameraRecordingsOn({ ...lk, ...at(SITE) }), { on: true, reason: null });
  assert.deepEqual(cameraRecordingsOn({ ...lk, ...site }), { on: false, reason: 'no_storage' });
});

test('what is written down and said is addresses only, never a key', () => {
  const note = recorderStorageNote(at(ELSEWHERE));
  assert.deepEqual(Object.keys(note).sort(), ['bucket', 'host', 'recorderRef', 'siteRef', 'state']);
  assert.ok(!JSON.stringify(note).includes('not-a-real-secret') && !JSON.stringify(note).includes('"AK"'));
  assert.ok(!JSON.stringify(note).includes('/storage/v1/s3'), 'the host, not the whole address');
  const line = recorderStorageLine(note);
  assert.equal(line, `The recorder is set to save into a different Supabase project (${ELSEWHERE}) than the one this site uses (${SITE}), so a recording can never arrive here.`);
  for (const env of [at(SITE), { ...site }]) assert.equal(recorderStorageLine(recorderStorageNote(env)), null, 'nothing to say when nothing is wrong');
  assert.equal(recorderStorageLine(null), null);
});

test('the post-show line: a wrong project is the reason, whatever that other project said', () => {
  const storageLine = recorderStorageLine(recorderStorageNote(at(ELSEWHERE)));
  const failed = recordingLine('failed', { reason: 'S3 upload failed: 413 EntityTooLarge', storageLine });
  assert.equal(failed, `The recording could not be saved. ${storageLine} What the recorder said: S3 upload failed: 413 EntityTooLarge`);
  assert.ok(!failed.includes('too big'), 'a refusal by the other project says nothing about the size limit of this one');
  assert.equal(recordingLine('none', { storageLine }), `This show was not recorded. ${storageLine}`);
  assert.equal(recordingLine('none'), 'This show was not recorded.');
  assert.ok(recordingLine('failed', { reason: 'S3 upload failed: 413 EntityTooLarge' }).includes('too big'), 'with the storage right, a size refusal still reads as one');
  assert.equal(recordingLine('ready', { storageLine }), 'Recording ready');
});

test('a show whose recorder was given no file ends as "not recorded", not as a recording that failed', async () => {
  // What LiveKit lists once the file output is withheld: the composite, sending the stream only.
  const streamOnly = { egressId: 'EG_s', roomName: 'show-83a3c6f2', status: 3, error: '', request: { case: 'roomComposite', value: { fileOutputs: [] } }, startedAt: 1n, endedAt: 2n, fileResults: [], streamResults: [{ url: 'rtmps://ingress' }] };
  const admin = { from: () => ({ select() { const q = { eq() { return q; }, order() { return q; }, async maybeSingle() { return { data: null }; }, then(res) { res({ data: [] }); } }; return q; } }) };
  const show = { id: 's1', room_name: 'show-83a3c6f2', artist_id: 'a', actual_started_at: '2026-12-24T15:52:04Z', actual_ended_at: '2026-12-24T16:02:19Z' };
  const r = await reconcileShowRecording(admin, { show, env: { ...lk, ...at(ELSEWHERE) }, client: { async listEgress() { return [streamOnly]; } }, verify: async () => { throw new Error('there is no file to check'); }, now: Date.parse('2026-12-24T16:20:00Z') });
  assert.equal(r.state, 'none');
  assert.equal(r.recording, null);
});

test('wired: the post-show question names the storage and writes it down once', () => {
  const route = read('app/api/artist/shows/[id]/recording/route.js');
  assert.ok(route.includes("const missing = (r.state === 'failed' || r.state === 'none') && Boolean(o.show.actual_ended_at);"));
  assert.ok(route.includes('const storage = missing ? recorderStorageNote() : null;'));
  assert.ok(route.includes("cause: r.state === 'failed' && !storageLine ? recorderCause(r.reason) : null"));
  assert.ok(route.includes(".eq('event_type', 'recorder_storage').order('id', { ascending: false }).limit(1)") && route.includes('if (last && last.state === storage.state && last.recorderRef === storage.recorderRef && last.siteRef === storage.siteRef) return;'), 'once per show while the answer is the same, again when it changes');
  assert.ok(read('lib/pipeline/livekitEgress.js').includes('if (!recorderStorageUsable(env)) return null;'));
});

// ── 29 Dec: the check itself was wrong on the one deploy it was written for ──
// What the staging server's environment really holds (read back from the
// two health events of 25 and 29 Dec): the PILOT's address in
// NEXT_PUBLIC_SUPABASE_URL, which Vercel gives every Preview, and
// Staging's in STAGING_SUPABASE_URL, which the build swaps in
// (lib/supabaseBuildEnv.cjs). The first version read the first one, so
// with the right keys in place it called Staging "a different project"
// and withheld it. Two shows went unrecorded.
const PILOT = 'jwnzhlfhwznatkrgsrqc';
const stagingServer = (recorderRef) => ({
  VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'staging',
  NEXT_PUBLIC_SUPABASE_URL: `https://${PILOT}.supabase.co`,
  STAGING_SUPABASE_URL: `https://${SITE}.supabase.co`,
  ...keys, LIVEKIT_S3_ENDPOINT: `https://${recorderRef}.storage.supabase.co/storage/v1/s3`,
});

test('29 Dec, as it should have gone: on the staging deploy the site is Staging, so Staging keys are the same project and the show is recorded', () => {
  const env = stagingServer(SITE);
  assert.equal(siteSupabaseUrl(env), `https://${SITE}.supabase.co`, 'the address the build swaps in, not the raw Preview variable');
  assert.deepEqual(recorderStorage(env), { state: 'same', recorderRef: SITE, siteRef: SITE, host: `${SITE}.storage.supabase.co`, bucket: 'recordings' });
  assert.equal(recorderStorageUsable(env), true);
  assert.ok(fileOutputFor('show-f70090ba', env), 'the recorder is handed its storage');
  assert.deepEqual(cameraRecordingsOn({ ...lk, ...env }), { on: true, reason: null });
  assert.equal(recorderStorageLine(recorderStorageNote(env)), null, 'and the post-show card has nothing to say about storage');
});

test('24 Dec, still caught: on the staging deploy the pilot\'s keys are another project, though they match the raw Preview variable', () => {
  const env = stagingServer(PILOT);
  assert.deepEqual([recorderStorage(env).state, recorderStorage(env).recorderRef, recorderStorage(env).siteRef], ['other_project', PILOT, SITE]);
  assert.equal(fileOutputFor('show-83a3c6f2', env), null);
});

test('every other deploy reads its own address as before: another preview branch, production, a test server', () => {
  // Another preview branch: no swap (the build guard refuses such a build unless it already points at Staging).
  assert.equal(siteSupabaseUrl({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'some-branch', NEXT_PUBLIC_SUPABASE_URL: `https://${SITE}.supabase.co`, STAGING_SUPABASE_URL: 'https://ignored.supabase.co' }), `https://${SITE}.supabase.co`);
  // Production never takes the staging variable, even if somebody set one there.
  assert.equal(siteSupabaseUrl({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'staging', NEXT_PUBLIC_SUPABASE_URL: 'https://gfvgveaovxquutvwjofa.supabase.co', STAGING_SUPABASE_URL: `https://${SITE}.supabase.co` }), 'https://gfvgveaovxquutvwjofa.supabase.co');
  assert.equal(siteSupabaseUrl({ SUPABASE_URL: `https://${SITE}.supabase.co` }), `https://${SITE}.supabase.co`);
  assert.equal(siteSupabaseUrl({}), '');
  // The staging rule with its variable missing falls through; it does not invent an address.
  assert.equal(siteSupabaseUrl({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'staging', NEXT_PUBLIC_SUPABASE_URL: `https://${PILOT}.supabase.co` }), `https://${PILOT}.supabase.co`);
});

test('the running server: what the build was compiled against wins over the raw variable', async () => {
  // Next replaces the words `process.env.NEXT_PUBLIC_SUPABASE_URL` at build time. Here that is acted out: the
  // module is loaded while the variable holds the built value, and the variable is then set to what the server
  // really has at run time on a Preview (the pilot's). No Vercel system variables, so only this path can be right.
  const saved = { ...process.env };
  try {
    for (const k of ['VERCEL_ENV', 'VERCEL_GIT_COMMIT_REF', 'STAGING_SUPABASE_URL', 'SUPABASE_URL']) delete process.env[k];
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${SITE}.supabase.co`;
    const built = await import('../lib/pipeline/recorderStorage.js?as-built-for-staging');
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${PILOT}.supabase.co`;
    Object.assign(process.env, keys, { LIVEKIT_S3_ENDPOINT: `https://${SITE}.storage.supabase.co/storage/v1/s3` });
    assert.equal(built.siteSupabaseUrl(), `https://${SITE}.supabase.co`);
    assert.equal(built.recorderStorage().state, 'same');
    // A copy of the environment is not the running server's: it is read as given.
    assert.equal(built.siteSupabaseUrl({ ...process.env }), `https://${PILOT}.supabase.co`);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test('the literal the build replaces is still a literal, and the staging rule is the build\'s own', () => {
  const lib = read('lib/pipeline/recorderStorage.js');
  assert.ok(lib.includes('const BUILT_SITE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;'), 'these exact words are what Next replaces; a lookup through a variable is not replaced');
  assert.ok(lib.includes("import buildEnv from '../supabaseBuildEnv.cjs';") && lib.includes('buildEnv.isStagingPreviewBuild(env)'), 'one rule, shared with next.config.js');
  const code = lib.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n');
  assert.equal((code.match(/env\.NEXT_PUBLIC_SUPABASE_URL/g) || []).length, 2, 'the literal, and the fallback for an environment that is not the running server\'s');
  // The server's own client reads it the same way, which is why the site was always on Staging while this check was not.
  assert.ok(read('lib/supabaseAdmin.js').includes('process.env.NEXT_PUBLIC_SUPABASE_URL'));
});

test('a server read is never answered from a cache: every request of the service-role client says no-store', async () => {
  // Staging, 25 to 27 Dec: three post-show questions for one show reached the database with a write and no read
  // at all. Next 14 had kept the first answers. (lib/freshFetch.js)
  const seen = [];
  const fake = async (input, init) => { seen.push([input, init]); return 'the answer'; };
  assert.equal(await freshFetch('https://x.supabase.co/rest/v1/shows?id=eq.1', { method: 'GET', headers: { apikey: 'k' } }, fake), 'the answer');
  assert.deepEqual(seen[0], ['https://x.supabase.co/rest/v1/shows?id=eq.1', { method: 'GET', headers: { apikey: 'k' }, cache: 'no-store' }], 'what was asked for is kept; no-store is added');
  await freshFetch('https://x', { cache: 'force-cache' }, fake);
  assert.equal(seen[1][1].cache, 'no-store', 'and it wins over a request that asks for the cache');
  await freshFetch('https://x', undefined, fake);
  assert.deepEqual(seen[2][1], { cache: 'no-store' });
  const admin = read('lib/supabaseAdmin.js');
  // Since 30 Dec it goes through timedFetch, which is freshFetch with a time limit on the call (docs/LAUNCH_CHECKLIST.md point 26).
  assert.match(read('lib/freshFetch.js'), /export function timedFetch\([^)]*\) \{[\s\S]*?return freshFetch\(input, \{ \.\.\.init, \.\.\.\(signal \? \{ signal \} : \{\}\) \}, fetchImpl\);/);
  assert.ok(admin.includes("import { timedFetch } from './freshFetch';") && admin.includes('global: { fetch: (input, init) => timedFetch(input, init) },'), 'the one client every server read and every session check passes through');
});
