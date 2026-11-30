// tests/upload-flow.test.mjs
// ─────────────────────────────────────────────────────────────
// Uploading from the phone: hash, sign, send, register, run for real
// with the network and the file replaced by fakes.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';

import { KIND, absoluteUploadUrl, contentTypeFor, createUploader } from '../native/src/uploadFlow.js';

const HASH = 'c'.repeat(64);
const FILE = { uri: 'file:///cache/song.mp3', name: 'song.mp3', size: 4_000_000, mimeType: 'audio/mpeg' };

function harness({ sign, register, put, hash = async () => HASH, sizeOf } = {}) {
  const calls = [];
  const upload = createUploader({
    storageRoot: 'https://proj.supabase.co',
    hashFile: async (uri) => { calls.push(['hash', uri]); return hash(uri); },
    sizeOf,
    api: async (path, { method, body }) => {
      calls.push([method, path, body]);
      if (path.endsWith('/upload-url')) return sign ? sign(body) : { ok: true, data: { path: 'tracks/u1/1-song.mp3', signedUrl: 'https://proj.supabase.co/storage/v1/object/upload/sign/recordings/x?token=t', contentType: body.contentType } };
      if (path.endsWith('/register')) return register ? register(body) : { ok: true, data: { track: { id: 'row1', sha256: body.sha256 } } };
      throw new Error(`unexpected ${path}`);
    },
    putFile: async (args) => { calls.push(['put', args.url, args.contentType]); args.onProgress?.(1); if (put) await put(args); },
  });
  return { upload, calls };
}

test('a backing track is hashed, signed, sent and registered, in that order, with the hash on both calls', async () => {
  const { upload, calls } = harness();
  const seen = [];
  const r = await upload({ kind: 'track', file: FILE, onProgress: (f) => seen.push(f) });

  assert.equal(r.ok, true);
  assert.equal(r.clip.id, 'row1');
  assert.deepEqual(calls.map((c) => c[0] === 'POST' ? c[1] : c[0]), ['hash', '/api/tracks/upload-url', 'put', '/api/tracks/register']);
  // The route refuses an upload with no sha256 and calls it a client
  // bug. It was one: the first uploader never sent it.
  assert.deepEqual(calls[1][2], { filename: 'song.mp3', size: 4_000_000, contentType: 'audio/mpeg', sha256: HASH });
  assert.deepEqual(calls[3][2], { path: 'tracks/u1/1-song.mp3', filename: 'song.mp3', sha256: HASH });
  assert.deepEqual(seen, [1]);
});

test('B-roll is not hashed, because its route wants none', async () => {
  const { upload, calls } = harness({ register: () => ({ ok: true, data: { clip: { id: 'clip1' } } }) });
  const r = await upload({ kind: 'broll', file: { uri: 'file:///c/a.mp4', name: 'a.mp4', size: 9, mimeType: 'video/mp4' } });
  assert.equal(r.clip.id, 'clip1');
  assert.ok(!calls.some((c) => c[0] === 'hash'));
  assert.ok(!('sha256' in calls[0][2]));
});

test('a track the library already holds is a success and is not sent again', async () => {
  const { upload, calls } = harness({ sign: () => ({ ok: true, data: { alreadyHave: true, track: { id: 'old' } } }) });
  const r = await upload({ kind: 'track', file: FILE });
  assert.deepEqual([r.ok, r.alreadyHave, r.clip.id], [true, true, 'old']);
  assert.ok(!calls.some((c) => c[0] === 'put'), 'nothing is transferred');
});

test('every failure is a sentence and none of them throws', async () => {
  const run = async (opts, file = FILE, kind = 'track') => harness(opts).upload({ kind, file });

  assert.equal((await run({}, FILE, 'nonsense')).error, 'Unknown kind of file.');
  assert.equal((await run({}, null)).error, 'No file was chosen.');
  assert.match((await run({ hash: async () => { throw new Error('gone'); } })).error, /could not read that file to check it: gone/);
  assert.equal((await run({ sign: () => ({ ok: false, data: { error: 'A backing track must be an audio file.' } }) })).error, 'A backing track must be an audio file.');
  assert.equal((await run({ sign: () => { throw new Error('offline'); } })).error, 'We could not start that upload: offline');
  assert.equal((await run({ sign: () => ({ ok: true, data: { path: 'p', signedUrl: '' } }) })).error, 'We could not work out where to send the file.');
  assert.equal((await run({ put: async () => { throw new Error('Storage refused the file (400).'); } })).error, 'Storage refused the file (400).');
  assert.equal((await run({ register: () => ({ ok: false, data: { error: 'The upload did not finish — nothing was saved. Try again.' } }) })).error, 'The upload did not finish — nothing was saved. Try again.');
  assert.match((await run({ register: () => ({ ok: false }) })).error, /uploaded but we could not add it/);
});

test('a file the picker did not describe is described from its name, or refused before anything is sent', async () => {
  // Android hands some audio files over as application/octet-stream, or
  // with no type. The route only accepts audio/, so a good .m4a was
  // being turned away as "not an audio file".
  assert.equal(contentTypeFor('track', { name: 'take 3.M4A', mimeType: 'application/octet-stream' }), 'audio/mp4');
  assert.equal(contentTypeFor('track', { name: 'song.mp3', mimeType: 'audio/*' }), 'audio/mpeg');
  assert.equal(contentTypeFor('track', { name: 'song.wav', mimeType: '' }), 'audio/wav');
  assert.equal(contentTypeFor('track', { name: 'song.flac', mimeType: 'audio/flac' }), 'audio/flac', 'a real type is kept');
  assert.equal(contentTypeFor('broll', { name: 'clip.mov' }), 'video/quicktime');
  // An .mp4 chosen as a TRACK is not relabelled as audio: the picker
  // said video, the name says video, and the route should say no.
  assert.equal(contentTypeFor('track', { name: 'clip.mp4', mimeType: 'video/mp4' }), 'video/mp4');
  assert.equal(contentTypeFor('track', { name: 'mystery', mimeType: 'application/octet-stream' }), '');

  const { upload, calls } = harness();
  const r = await upload({ kind: 'track', file: { uri: 'file:///c/x', name: 'mystery', size: 10, mimeType: 'application/octet-stream' } });
  assert.equal(r.ok, false);
  assert.match(r.error, /what kind of file/);
  assert.equal(calls.length, 0, 'nothing was hashed or sent');

  const named = harness();
  await named.upload({ kind: 'track', file: { uri: 'file:///c/x.m4a', name: 'x.m4a', size: 10, mimeType: 'application/octet-stream' } });
  assert.equal(named.calls[1][2].contentType, 'audio/mp4');
  assert.equal(named.calls[2][2], 'audio/mp4', 'and the transfer carries the same type');
});

test('a size the picker left out is read from the file, and a file with no size is refused', async () => {
  const sized = harness({ sizeOf: async () => 1234 });
  await sized.upload({ kind: 'track', file: { ...FILE, size: 0 } });
  assert.equal(sized.calls[1][2].size, 1234);

  const unsized = harness({ sizeOf: async () => { throw new Error('nope'); } });
  const r = await unsized.upload({ kind: 'track', file: { ...FILE, size: 0 } });
  assert.deepEqual([r.ok, r.error], [false, 'We could not read that file. Choose it again.']);
});

test('the signed URL is made absolute whichever shape storage returns it in', () => {
  const root = 'https://proj.supabase.co/';
  assert.equal(absoluteUploadUrl('https://x.test/a?token=1', root), 'https://x.test/a?token=1');
  assert.equal(absoluteUploadUrl('/object/upload/sign/b/p?token=1', root), 'https://proj.supabase.co/storage/v1/object/upload/sign/b/p?token=1');
  assert.equal(absoluteUploadUrl('/storage/v1/object/upload/sign/b/p', root), 'https://proj.supabase.co/storage/v1/object/upload/sign/b/p');
  assert.equal(absoluteUploadUrl('object/upload/sign/b/p', root), 'https://proj.supabase.co/storage/v1/object/upload/sign/b/p');
  assert.equal(absoluteUploadUrl('/object/x', ''), null, 'a relative path with nowhere to hang it is refused, not guessed');
  assert.equal(absoluteUploadUrl('', root), null);
});

test('tracks are the hashed kind and B-roll is not', () => {
  assert.equal(KIND.track.hashed, true);
  assert.equal(KIND.broll.hashed, false);
  assert.equal(KIND.track.api, '/api/tracks');
  assert.equal(KIND.broll.api, '/api/broll');
});
