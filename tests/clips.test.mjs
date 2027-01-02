import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { checkClipRequest, ffmpegArgs, isOwnClipPath, clipPath, didNotSave } from '../lib/clips.js';
import { countdownText } from '../lib/countdown.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a clip is 1 to 90 seconds, has a name, and stops where the recording stops', () => {
  assert.equal(checkClipRequest({ startMs: 0, endMs: 500, title: 'x' }).error.includes('second'), true);
  assert.equal(checkClipRequest({ startMs: 0, endMs: 91000, title: 'x' }).error.includes('90'), true);
  assert.ok(checkClipRequest({ startMs: 0, endMs: 5000, title: '  ' }).error);
  assert.deepEqual(checkClipRequest({ startMs: 1000, endMs: 90000, title: 'Hook' }, 20000), { startMs: 1000, endMs: 20000, title: 'Hook', sound: true, visibility: 'private' });
});

test('only a path in the artist’s own clips folder is ever signed', () => {
  assert.equal(isOwnClipPath(clipPath('a', 'b'), 'a'), true);
  assert.equal(isOwnClipPath('recordings/show-1.mp4', 'a'), false);
  assert.equal(isOwnClipPath('clips/other/b.mp4', 'a'), false);
  assert.equal(isOwnClipPath('clips/a/../other/b.mp4', 'a'), false);
});

test('a recording that never reached storage says so', () => {
  assert.equal(didNotSave({ size_bytes: 0 }), true);
  assert.equal(didNotSave({ ended_reason: 'S3 upload failed: 413 EntityTooLarge' }), true);
  assert.equal(didNotSave({ size_bytes: 75457664 }), false);
});

test('the cutter really cuts, with and without sound', (t) => {
  let ffmpeg = null;
  try { ffmpeg = createRequire(import.meta.url)('ffmpeg-static'); } catch { /* not installed here */ }
  if (!ffmpeg || !existsSync(ffmpeg)) return t.skip('no ffmpeg in this environment');
  const src = join(tmpdir(), `clip-src-${process.pid}.mp4`);
  const out = join(tmpdir(), `clip-out-${process.pid}.mp4`);
  execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=180x320:rate=30', '-f', 'lavfi', '-i', 'sine', '-t', '12', '-c:v', 'libx264', '-g', '30', '-c:a', 'aac', src]);
  for (const sound of [true, false]) {
    execFileSync(ffmpeg, ffmpegArgs({ input: src, startMs: 3000, endMs: 8000, sound, output: out }));
    assert.ok(statSync(out).size > 1000);
    let info = '';
    try { execFileSync(ffmpeg, ['-hide_banner', '-i', out], { stdio: 'pipe' }); } catch (e) { info = String(e.stderr); }
    const [, m, s] = info.match(/Duration: 00:(\d+):([\d.]+)/);
    assert.ok(Math.abs(Number(m) * 60 + Number(s) - 5) < 1.2, info);
    assert.equal(/Audio:/.test(info), sound);
  }
  rmSync(src, { force: true }); rmSync(out, { force: true });
});

test('a device cannot write where a file lives', () => {
  const sql = read('supabase/migrations/20270102100000_clips_and_recording_columns.sql');
  assert.match(sql, /revoke insert, update on public\.recordings from anon, authenticated/);
  assert.doesNotMatch(sql.match(/grant update \(([^)]*)\) on public\.recordings/)[1], /storage_path/);
});

test('the countdown reads like a clock', () => {
  assert.equal(countdownText(0), 'Starting now');
  assert.equal(countdownText(65000), '01:05');
  assert.equal(countdownText(3 * 3600000 + 5000), '3:00:05');
  assert.match(countdownText(2 * 86400000 + 3600000), /^2d 01h/);
});
