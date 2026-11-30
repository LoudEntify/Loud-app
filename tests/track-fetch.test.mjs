// tests/track-fetch.test.mjs
// ─────────────────────────────────────────────────────────────
// Getting a backing track onto the phone, with every part that touches
// the phone replaced by a fake.
//
// Before 30 November this logic lived in a file that imported the
// phone's file system, so it could not run here, and the only test of
// it matched its source text. It had never worked: the file functions
// it called throw on this Expo version. A test that reads the code
// cannot find that. A test that RUNS the code can, so this one does.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createTrackFetcher } from '../native/src/trackFetch.js';
import { trackIdentityOk, describeIdentity } from '../lib/audio/tracks.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rules = { trackIdentityOk, describeIdentity };
const GOOD = 'a'.repeat(64);
const BAD = 'b'.repeat(64);

/** A file system in a Map: path -> the hash of what is "in" the file. */
function fakePhone({ files = {}, served = GOOD, downloadOk = true, signed = { ok: true, url: 'https://storage.test/t' } } = {}) {
  const disk = new Map(Object.entries(files));
  const log = [];
  return {
    disk,
    log,
    deps: {
      rules,
      fs: {
        cachePathFor: (id) => `/cache/${id}`,
        exists: async (p) => disk.has(p),
        remove: async (p) => { log.push(`remove ${p}`); disk.delete(p); },
        ensureDir: async () => { log.push('ensureDir'); },
        download: async (url, to, onProgress) => {
          log.push(`download ${url}`);
          onProgress(0.5); onProgress(1);
          if (!downloadOk) return false;
          disk.set(to, served);
          return true;
        },
        move: async (from, to) => { log.push(`move ${from} ${to}`); disk.set(to, disk.get(from)); disk.delete(from); },
      },
      hashFile: async (p) => disk.get(p) ?? null,
      signedUrl: async () => signed,
    },
  };
}

test('a track that is not on the phone is downloaded, checked, and only then put in place', async () => {
  const phone = fakePhone();
  const seen = [];
  const r = await createTrackFetcher(phone.deps)({ id: 't1', rowHash: GOOD, onProgress: (f) => seen.push(f) });

  assert.deepEqual(r, { ok: true, path: '/cache/t1', reason: null, cached: false });
  assert.deepEqual(seen, [0.5, 1], 'progress reaches the screen');
  assert.equal(phone.disk.get('/cache/t1'), GOOD);
  assert.ok(!phone.disk.has('/cache/t1.part'), 'nothing half-finished is left behind');
  // Downloaded to a .part and moved once whole: that order is what
  // makes a file at the real path trustworthy.
  const dl = phone.log.findIndex((l) => l.startsWith('download'));
  const mv = phone.log.findIndex((l) => l.startsWith('move /cache/t1.part /cache/t1'));
  assert.ok(dl >= 0 && mv > dl);
});

test('a track already on the phone is used without downloading, but only after it is re-checked', async () => {
  const phone = fakePhone({ files: { '/cache/t1': GOOD } });
  const r = await createTrackFetcher(phone.deps)({ id: 't1', rowHash: GOOD });
  assert.equal(r.ok, true);
  assert.equal(r.cached, true);
  assert.ok(!phone.log.some((l) => l.startsWith('download')));
});

test('a cached file that is not the right recording is thrown away and fetched again', async () => {
  const phone = fakePhone({ files: { '/cache/t1': BAD } });
  const r = await createTrackFetcher(phone.deps)({ id: 't1', rowHash: GOOD });
  assert.equal(r.ok, true);
  assert.equal(r.cached, false);
  assert.equal(phone.disk.get('/cache/t1'), GOOD);
});

test('a download that is not the recording on the row is refused, in words, and removed', async () => {
  const phone = fakePhone({ served: BAD });
  const r = await createTrackFetcher(phone.deps)({ id: 't1', rowHash: GOOD });
  assert.equal(r.ok, false);
  assert.match(r.reason, /not the one your cue sheet was written against/);
  assert.equal(phone.disk.size, 0, 'the wrong file is not left for the next cue to find');
});

test('a row with no hash is refused rather than played unchecked', async () => {
  // This is the bug the Studio screen had: it passed no hash at all.
  // The refusal is right. The screen now passes the row's hash.
  const phone = fakePhone();
  const r = await createTrackFetcher(phone.deps)({ id: 't1', rowHash: undefined });
  assert.equal(r.ok, false);
  assert.match(r.reason, /could not check/);
  assert.equal(phone.disk.size, 0);
});

test('every way of not getting the file ends in a sentence, never a throw', async () => {
  const fetchWith = (opts, over = {}) => {
    const phone = fakePhone(opts);
    Object.assign(phone.deps.fs, over);
    return createTrackFetcher(phone.deps)({ id: 't1', rowHash: GOOD });
  };

  assert.equal((await createTrackFetcher(fakePhone().deps)({ rowHash: GOOD })).reason, 'No track was chosen.');
  assert.equal((await fetchWith({ signed: { ok: false, error: 'No such track.' } })).reason, 'No such track.');
  assert.equal((await fetchWith({ signed: { ok: true, url: null } })).reason, 'That track has no file behind it.');
  assert.equal((await fetchWith({ downloadOk: false })).reason, 'The download did not finish.');
  assert.equal((await fetchWith({}, { cachePathFor: () => null })).reason, 'This phone has nowhere to keep a track.');

  const thrown = await fetchWith({}, { download: async () => { throw new Error('socket closed'); } });
  assert.deepEqual([thrown.ok, thrown.reason], [false, 'socket closed']);

  // The file system refusing to answer "is it there" means "fetch it".
  const flaky = await fetchWith({}, { exists: async () => { throw new Error('io'); } });
  assert.equal(flaky.ok, true);
});

test('a fetcher cannot be built without the identity rule', () => {
  assert.throws(() => createTrackFetcher({ fs: {}, hashFile: async () => GOOD, signedUrl: async () => ({}) }), /identity rules/);
});

test('the phone wiring uses the file functions that exist on this Expo version', () => {
  const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

  // expo-file-system 57 keeps getInfoAsync, downloadAsync and the rest
  // only under /legacy. Imported from the main entry they exist and
  // throw when called, which is how every upload and every cue failed
  // without a single build error.
  const LEGACY_ONLY = /\b(getInfoAsync|makeDirectoryAsync|deleteAsync|moveAsync|createDownloadResumable|readAsStringAsync|cacheDirectory)\b/;
  for (const file of ['native/src/trackLoader.js', 'native/src/upload.js', 'native/src/fileHash.js']) {
    const src = code(file);
    const main = src.match(/import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\})\s+from\s+'expo-file-system'/);
    if (!main) continue;
    const ns = main[1];
    const named = main[2] || '';
    assert.ok(!LEGACY_ONLY.test(named), `${file} imports a removed function from expo-file-system`);
    if (ns) assert.ok(!new RegExp(`\\b${ns}\\.(?:${LEGACY_ONLY.source.slice(3, -3)})\\b`).test(src), `${file} calls a removed function on expo-file-system`);
  }
  const loader = code('native/src/trackLoader.js');
  assert.match(loader, /from 'expo-file-system\/legacy'/);
  assert.match(loader, /createTrackFetcher\(/, 'and the decisions are the tested ones');
  assert.match(loader, /rules: \{ trackIdentityOk, describeIdentity \}/);
});
