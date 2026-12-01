// A show's cover: a picture or a short video, up to 50 MB (Korey, 1 Dec,
// point 8). The rules, the upload, and one cover heard at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COVER_BUCKET, MAX_COVER_BYTES, MAX_COVER_MB, COVER_MIME_TYPES, coverKindOfType, coverKindOfUrl, checkCover,
  coverObjectPath, isOwnCoverPath, coverPublicUrl, isOwnCoverUrl, megabytesOf,
} from '../lib/showCover.js';
import { createCoverSound } from '../lib/coverSound.js';
import { KIND, contentTypeFor, createUploader } from '../native/src/uploadFlow.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ROOT = 'https://abc.supabase.co';
const ME = '7b1c0c0e-1111-4222-8333-444455556666';
const OTHER = '9d9d9d9d-1111-4222-8333-444455556666';

test('a cover is a picture or a video, and nothing else', () => {
  assert.equal(coverKindOfType('image/jpeg'), 'picture');
  assert.equal(coverKindOfType('IMAGE/PNG'), 'picture');
  assert.equal(coverKindOfType('video/mp4; codecs=avc1'), 'video');
  assert.equal(coverKindOfType('video/quicktime'), 'video');
  assert.equal(coverKindOfType('audio/mpeg'), null);
  assert.equal(coverKindOfType('image/svg+xml'), null, 'a drawing that can carry script is not a cover');
  assert.equal(coverKindOfType('application/pdf'), null);
  assert.equal(coverKindOfType(''), null);
});

test('up to 50 MB and not a byte more, in a sentence a person can act on', () => {
  assert.equal(MAX_COVER_MB, 50);
  assert.equal(MAX_COVER_BYTES, 52428800);
  assert.deepEqual(checkCover({ contentType: 'video/mp4', size: MAX_COVER_BYTES }), { ok: true, kind: 'video' });
  assert.deepEqual(checkCover({ contentType: 'image/png', size: 1 }), { ok: true, kind: 'picture' });
  const big = checkCover({ contentType: 'video/mp4', size: MAX_COVER_BYTES + 1 });
  assert.equal(big.ok, false);
  assert.match(big.error, /50 MB/);
  assert.match(checkCover({ contentType: 'video/mp4', size: 73 * 1024 * 1024 }).error, /^That file is 73 MB\./);
  assert.match(checkCover({ contentType: 'audio/mpeg', size: 10 }).error, /picture .* or a video/);
  assert.equal(checkCover({ contentType: 'image/png', size: 0 }).ok, false);
  assert.equal(checkCover({ contentType: 'image/png', size: 'x' }).ok, false);
  assert.equal(megabytesOf(1572864), 1.5);
});

test('the server names every cover by its kind, in the artist\'s own folder', () => {
  assert.equal(coverObjectPath(ME, 'video/mp4', 'aaaa-bbbb'), `${ME}/aaaa-bbbb.mp4`);
  assert.equal(coverObjectPath(ME, 'image/jpeg', 'aaaa-bbbb'), `${ME}/aaaa-bbbb.jpg`);
  assert.equal(coverObjectPath(ME, 'video/quicktime', '../../x'), `${ME}/x.mov`, 'nothing in the name can climb out of the folder');
  assert.equal(coverObjectPath(ME, 'audio/mpeg', 'a'), null);
  assert.equal(coverObjectPath('', 'image/png', 'a'), null);
  assert.equal(isOwnCoverPath(`${ME}/aaaa-bbbb.mp4`, ME), true);
  assert.equal(isOwnCoverPath(`${OTHER}/aaaa-bbbb.mp4`, ME), false);
  assert.equal(isOwnCoverPath(`${ME}/../${OTHER}/a.mp4`, ME), false);
  assert.equal(isOwnCoverPath(`${ME}/a/b.mp4`, ME), false);
  assert.equal(isOwnCoverPath(null, ME), false);
});

test('how a cover is drawn is read from its address', () => {
  assert.equal(coverKindOfUrl(`${ROOT}/storage/v1/object/public/${COVER_BUCKET}/${ME}/a.mp4`), 'video');
  assert.equal(coverKindOfUrl('https://x/y/clip.MOV?download=1'), 'video');
  assert.equal(coverKindOfUrl('https://x/y/pic.webp'), 'picture');
  assert.equal(coverKindOfUrl('https://old.example/cover'), 'picture', 'a cover from before this, with no extension, is a picture as it always was');
  assert.equal(coverKindOfUrl(''), null);
  assert.equal(coverKindOfUrl(null), null);
});

test('a booking can only carry one of the artist\'s own covers', () => {
  const mine = coverPublicUrl(ROOT, `${ME}/aaaa-bbbb.mp4`);
  assert.equal(mine, `${ROOT}/storage/v1/object/public/show-covers/${ME}/aaaa-bbbb.mp4`);
  assert.equal(isOwnCoverUrl(mine, { root: ROOT, userId: ME }), true);
  assert.equal(isOwnCoverUrl(mine, { root: `${ROOT}/`, userId: ME }), true);
  assert.equal(isOwnCoverUrl(mine, { root: ROOT, userId: OTHER }), false, 'somebody else\'s cover');
  assert.equal(isOwnCoverUrl('https://evil.example/tracker.png', { root: ROOT, userId: ME }), false, 'any other address');
  assert.equal(isOwnCoverUrl(`${ROOT}/storage/v1/object/public/avatars/${ME}/a.png`, { root: ROOT, userId: ME }), false, 'another bucket');
  assert.equal(isOwnCoverUrl(`${ROOT}/storage/v1/object/public/show-covers/${ME}/a.png?x=1`, { root: ROOT, userId: ME }), false);
  assert.equal(isOwnCoverUrl(`${ROOT}/storage/v1/object/public/show-covers/${ME}/a.exe`, { root: ROOT, userId: ME }), false);
  assert.equal(isOwnCoverUrl(mine, { root: '', userId: ME }), false);
  assert.match(read('app/api/artist/shows/route.js'), /values\.coverUrl && !isOwnCoverUrl\(values\.coverUrl, \{ root: process\.env\.NEXT_PUBLIC_SUPABASE_URL, userId: auth\.user\.id \}\)/);
});

test('the bucket itself holds the same limits as the code', () => {
  const sql = read('supabase/migrations/20261201200000_show_covers_bucket.sql');
  assert.match(sql, new RegExp(`'${COVER_BUCKET}', '${COVER_BUCKET}', true, ${MAX_COVER_BYTES},`));
  for (const t of COVER_MIME_TYPES) assert.ok(sql.includes(`'${t}'`), `${t} is allowed by the bucket`);
  const listed = sql.match(/array\[([^\]]+)\]/)[1].split(',').map((x) => x.trim().replace(/'/g, ''));
  assert.deepEqual(listed.sort(), [...COVER_MIME_TYPES].sort(), 'and the bucket allows nothing the code does not');
  assert.doesNotMatch(sql, /create policy/i, 'nobody writes to it directly');
  assert.ok(read('supabase/rollbacks/20261201200000_show_covers_bucket.sql').includes("delete from storage.buckets where id = 'show-covers'"));
});

test('only one cover is heard at a time, and a cover that leaves gives the sound up', () => {
  const sound = createCoverSound();
  const seen = [];
  const off = sound.subscribe((k) => seen.push(k));
  assert.equal(sound.isOn('a'), false, 'a cover starts silent');
  assert.equal(sound.toggle('a'), true);
  assert.equal(sound.isOn('a'), true);
  assert.equal(sound.toggle('b'), true, 'turning another on');
  assert.equal(sound.isOn('a'), false, 'turns the first off');
  assert.equal(sound.toggle('b'), false, 'pressing again mutes it');
  sound.toggle('a');
  sound.release('b');
  assert.equal(sound.isOn('a'), true, 'a cover that never had the sound cannot take it away');
  sound.release('a');
  assert.equal(sound.get(), null);
  assert.equal(sound.toggle(''), false);
  assert.deepEqual(seen, ['a', 'b', null, 'a', null]);
  off();
  sound.toggle('a');
  assert.equal(seen.length, 5);
});

test('the phone knows a cover from its name when the picker will not say', () => {
  assert.deepEqual(KIND.cover.type, ['image/*', 'video/*']);
  assert.equal(contentTypeFor('cover', { name: 'poster.JPG', mimeType: 'image/*' }), 'image/jpeg');
  assert.equal(contentTypeFor('cover', { name: 'promo.mov', mimeType: 'application/octet-stream' }), 'video/quicktime');
  assert.equal(contentTypeFor('cover', { name: 'promo.mp4', mimeType: 'video/mp4' }), 'video/mp4');
  assert.equal(contentTypeFor('cover', { name: 'song.mp3', mimeType: 'audio/mpeg' }), 'audio/mpeg', 'left for the server to refuse in its own words');
  // The older kinds are unchanged.
  assert.equal(contentTypeFor('track', { name: 'take.m4a', mimeType: 'application/octet-stream' }), 'audio/mp4');
  assert.equal(contentTypeFor('broll', { name: 'clip.mov' }), 'video/quicktime');
  assert.equal(contentTypeFor('track', { name: 'clip.mp4', mimeType: 'video/mp4' }), 'video/mp4');
});

test('a cover goes up in the same three steps and comes back as an address', async () => {
  const calls = [];
  const upload = createUploader({
    hashFile: async () => { throw new Error('a cover is not hashed'); },
    storageRoot: ROOT,
    api: async (path, { body }) => {
      calls.push([path, body]);
      if (path.endsWith('/upload-url')) return { ok: true, data: { path: `${ME}/x.mp4`, signedUrl: `/object/upload/sign/show-covers/${ME}/x.mp4?token=t`, contentType: 'video/mp4' } };
      return { ok: true, data: { ok: true, clip: { url: coverPublicUrl(ROOT, `${ME}/x.mp4`), kind: 'video', size: 5 } } };
    },
    putFile: async ({ url, contentType, onProgress }) => { calls.push(['PUT', url, contentType]); onProgress?.(1); },
  });
  let progress = 0;
  const r = await upload({ kind: 'cover', file: { uri: 'file:///promo.mp4', name: 'promo.mp4', size: 5, mimeType: 'video/mp4' }, onProgress: (p) => { progress = p; } });
  assert.equal(r.ok, true);
  assert.equal(r.clip.kind, 'video');
  assert.equal(coverKindOfUrl(r.clip.url), 'video');
  assert.equal(progress, 1);
  assert.deepEqual(calls.map((c) => c[0]), ['/api/artist/cover/upload-url', 'PUT', '/api/artist/cover/register']);
  assert.deepEqual(calls[0][1], { filename: 'promo.mp4', size: 5, contentType: 'video/mp4' });
  assert.equal(calls[1][1], `${ROOT}/storage/v1/object/upload/sign/show-covers/${ME}/x.mp4?token=t`);
});

test('the routes check who is asking, and the second one reads the size from storage', () => {
  const a = read('app/api/artist/cover/upload-url/route.js');
  const b = read('app/api/artist/cover/register/route.js');
  for (const src of [a, b]) assert.match(src, /verifyArtistAuth\(request\)/);
  assert.match(a, /checkCover\(\{ contentType, size: body\.size \}\)/);
  assert.match(a, /coverObjectPath\(auth\.user\.id, contentType, randomUUID\(\)\)/, 'the address is chosen by the server');
  assert.match(b, /isOwnCoverPath\(path, auth\.user\.id\)/);
  assert.match(b, /object\.metadata\?\.size/);
  assert.match(b, /size > MAX_COVER_BYTES\) \{ await drop\(\)/);
});

test('the cover is drawn where people meet a show, and a video starts silent', () => {
  const cover = read('native/src/ShowCover.js');
  assert.match(cover, /p\.loop = true;/);
  assert.match(cover, /p\.muted = true;/);
  assert.match(cover, /coverSound\.toggle\(key\)/);
  assert.match(cover, /if \(!active\) coverSound\.release\(key\)/);
  assert.match(cover, /width: 44, height: 44/, 'the speaker button is a full touch target');
  assert.match(read('native/app/artist/schedule.js'), /kind: 'cover'/);
  assert.match(read('native/app/artist/schedule.js'), /coverUrl: cover\?\.url \|\| null/);
  assert.match(read('native/app/(tabs)/discover.js'), /<ShowCover url=\{show\.cover_url\} active=\{active\}/);
  assert.match(read('native/app/show/[id].js'), /<ShowCover url=\{show\.cover_url\}/);
  const web = read('components/site/CoverMedia.jsx');
  assert.match(web, /autoPlay loop muted playsInline/);
  // A video address is never handed to an <img> or to a link preview.
  assert.doesNotMatch(read('components/site/ShowCards.jsx'), /show\.cover_url \? <img/);
  assert.match(read('app/s/[id]/page.js'), /coverKindOfUrl\(show\.cover_url\) === 'picture' && show\.cover_url/);
  assert.match(read('app/show/[id]/page.js'), /coverKindOfUrl\(show\.cover_url\) === 'picture' && show\.cover_url/);
});
