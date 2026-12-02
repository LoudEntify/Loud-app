// Cueing the cuts for a backing track on the phone, and the director
// following them in the show (Korey, 1 Dec, point 7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CUE_CAMERAS, CUE_ROLES, SAME_MOMENT_MS, MAX_CUES, cueClock, cueFor, addCue, removeCue, cueLine, cueCountLine,
  cueIndexAt, cueToTake, cuesFromSheet, sheetBody, cuesDiffer, musicMs,
} from '../lib/cueTake.js';
import { validateCueSheet } from '../lib/cueSheetValidation.js';
import { SHOT_KEYS } from '../lib/shotTypes.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const HASH = 'a'.repeat(64);

test('a cue names one of the artist\'s cameras, in the cue sheet\'s own shape', () => {
  assert.deepEqual(CUE_ROLES, ['main', 'side', 'close']);
  assert.deepEqual(CUE_CAMERAS.map((c) => c.label), ['Main', 'Side', 'Close']);
  const c = cueFor('close', 42537);
  assert.deepEqual(Object.keys(c), ['timestamp_ms', 'shot_type', 'slot_role']);
  assert.equal(c.timestamp_ms, 42500, 'to the tenth of a second');
  assert.equal(c.slot_role, 'close');
  assert.ok(SHOT_KEYS.includes(c.shot_type), 'the shot is one the grammar already has');
  assert.equal(cueFor('broll', 100), null, 'a library clip is not cued from the phone');
  assert.equal(cueFor('nonsense', 100), null);
  assert.equal(cueFor('main', -50).timestamp_ms, 0);
  // Every cue the phone can make passes the cue sheet's own validation.
  for (const role of CUE_ROLES) assert.deepEqual(validateCueSheet([cueFor(role, 1000)]).errors, []);
});

test('the clock a cue is shown with', () => {
  assert.equal(cueClock(0), '0:00.0');
  assert.equal(cueClock(42537), '0:42.5');
  assert.equal(cueClock(61000), '1:01.0');
  assert.equal(cueClock(605900), '10:05.9');
  assert.equal(cueClock('x'), '0:00.0');
  assert.equal(cueLine(cueFor('side', 7200)), 'Side at 0:07.2');
  assert.equal(cueCountLine([]), 'No cuts yet');
  assert.equal(cueCountLine([1]), '1 cut');
  assert.equal(cueCountLine([1, 2, 3]), '3 cuts');
});

test('taps become a sheet in time order, and a second tap in the same moment replaces the first', () => {
  let cues = [];
  let r = addCue(cues, cueFor('close', 30000)); cues = r.cues;
  assert.equal(r.added, true);
  assert.equal(r.line, 'Close at 0:30.0');
  cues = addCue(cues, cueFor('main', 10000)).cues;
  cues = addCue(cues, cueFor('side', 20000)).cues;
  assert.deepEqual(cues.map((c) => c.slot_role), ['main', 'side', 'close']);
  // Changed their mind a fifth of a second later.
  cues = addCue(cues, cueFor('close', 20000 + SAME_MOMENT_MS - 100)).cues;
  assert.deepEqual(cues.map((c) => [c.slot_role, c.timestamp_ms]), [['main', 10000], ['close', 20200], ['close', 30000]]);
  // Far enough apart is a new cue.
  cues = addCue(cues, cueFor('side', 20200 + SAME_MOMENT_MS)).cues;
  assert.equal(cues.length, 4);
  assert.deepEqual(removeCue(cues, 1).map((c) => c.timestamp_ms), [10000, 20500, 30000]);
  assert.equal(removeCue(cues, 99).length, 4);
  assert.equal(addCue(cues, null).added, false);
  assert.deepEqual(validateCueSheet(cues).errors, []);
});

test('a sheet is full at two hundred cuts, and says so', () => {
  let cues = [];
  for (let i = 0; i < MAX_CUES; i += 1) cues = addCue(cues, cueFor('main', i * 1000)).cues;
  assert.equal(cues.length, MAX_CUES);
  const r = addCue(cues, cueFor('side', 999000));
  assert.equal(r.added, false);
  assert.match(r.line, /200 cuts/);
  assert.equal(addCue(cues, cueFor('side', 5000)).added, true, 'replacing one is still allowed');
});

test('where the track is in its sheet', () => {
  const cues = [cueFor('main', 1000), cueFor('close', 5000), cueFor('side', 9000)];
  assert.equal(cueIndexAt(cues, 0), -1);
  assert.equal(cueIndexAt(cues, 999), -1);
  assert.equal(cueIndexAt(cues, 1000), 0);
  assert.equal(cueIndexAt(cues, 8999), 1);
  assert.equal(cueIndexAt(cues, 60000), 2);
  assert.equal(cueIndexAt([], 5000), -1);
  assert.equal(cueIndexAt(null, 5000), -1);
});

test('in the show the director takes each cue once, as the track reaches it', () => {
  const cues = [cueFor('main', 1000), cueFor('close', 5000), cueFor('side', 9000)];
  let last = -1; const taken = [];
  for (let ms = 0; ms <= 10000; ms += 250) {
    const r = cueToTake({ cues, positionMs: ms, playing: true, mode: 'auto', last });
    last = r.index;
    if (r.take) taken.push([ms, r.take]);
  }
  assert.deepEqual(taken, [[1000, 'main'], [5000, 'close'], [9000, 'side']]);
});

test('a paused track moves nothing, and a hand on the camera is left alone until Auto', () => {
  const cues = [cueFor('main', 1000), cueFor('close', 5000)];
  assert.deepEqual(cueToTake({ cues, positionMs: 6000, playing: false, mode: 'auto', last: -1 }), { take: null, index: -1 });
  // Manual: nothing is taken, and the cue is not marked as taken either,
  // so handing back to Auto picks up the cue in force at once.
  assert.deepEqual(cueToTake({ cues, positionMs: 6000, playing: true, mode: 'manual', last: 0 }), { take: null, index: 0 });
  assert.deepEqual(cueToTake({ cues, positionMs: 6000, playing: true, mode: 'auto', last: 0 }), { take: 'close', index: 1 });
  // Already taken: not again a quarter of a second later.
  assert.deepEqual(cueToTake({ cues, positionMs: 6250, playing: true, mode: 'auto', last: 1 }), { take: null, index: 1 });
  // Back to the start: the first cue is taken again when the track reaches it.
  assert.deepEqual(cueToTake({ cues, positionMs: 0, playing: true, mode: 'auto', last: 1 }), { take: null, index: -1 });
  assert.deepEqual(cueToTake({ cues, positionMs: 1200, playing: true, mode: 'auto', last: -1 }), { take: 'main', index: 0 });
  // No sheet at all.
  assert.deepEqual(cueToTake({ cues: [], positionMs: 1200, playing: true, mode: 'auto', last: -1 }), { take: null, index: -1 });
});

test('a sheet made on the website keeps what the phone does not edit', () => {
  const clip = { timestamp_ms: 3000, shot_type: 'bRollClip', slot_role: 'broll', clip_id: 'clip-1' };
  const move = { timestamp_ms: 8000, shot_type: 'pan', slot_role: 'main', motion: { direction: 'left' } };
  const sheet = { cues: [cueFor('close', 5000), clip, move, cueFor('main', 1000), { timestamp_ms: 'bad' }] };
  assert.ok(SHOT_KEYS.includes('bRollClip') && SHOT_KEYS.includes('pan'));
  const { cues, kept } = cuesFromSheet(sheet);
  assert.deepEqual(cues.map((c) => c.slot_role), ['main', 'close'], 'the phone shows the camera cuts, in order');
  assert.equal(kept.length, 2, 'the clip and the moving shot are kept aside, and the broken row is dropped');
  const body = sheetBody({ trackHash: HASH, title: 'My song', cues: addCue(cues, cueFor('side', 7000)).cues, kept });
  assert.equal(body.track_hash, HASH);
  assert.equal(body.name, 'Default');
  assert.equal(body.fallback_behaviour, 'hold_last');
  assert.equal(body.track_label, 'My song');
  assert.equal(body.cues.length, 3 + kept.length);
  assert.ok(body.cues.some((c) => c.clip_id === 'clip-1'), 'the clip cue made on the website is still there');
  assert.ok(body.cues.some((c) => c.shot_type === 'pan' && c.motion), 'and so is the moving shot, with its motion');
  assert.deepEqual(body.cues.map((c) => c.timestamp_ms), [...body.cues.map((c) => c.timestamp_ms)].sort((a, b) => a - b));
  assert.deepEqual(cuesFromSheet(null), { cues: [], kept: [] });
});

test('a sheet is only saved under a real track, and only with real cues', () => {
  assert.equal(sheetBody({ trackHash: 'short', cues: [] }), null);
  assert.equal(sheetBody({ trackHash: null, cues: [] }), null);
  assert.equal(sheetBody({ trackHash: HASH, cues: [{ timestamp_ms: 1, shot_type: 'made-up', slot_role: 'main' }] }), null);
  assert.deepEqual(sheetBody({ trackHash: HASH, cues: [] }).cues, [], 'an empty sheet can be saved: it clears the cuts');
});

test('unsaved changes are noticed', () => {
  const a = [cueFor('main', 1000), cueFor('close', 5000)];
  assert.equal(cuesDiffer(a, [cueFor('main', 1000), cueFor('close', 5000)]), false);
  assert.equal(cuesDiffer(a, [cueFor('main', 1000)]), true);
  assert.equal(cuesDiffer(a, [cueFor('main', 1000), cueFor('side', 5000)]), true);
  assert.equal(cuesDiffer([], null), false);
});

test('there is a way in from kit check step 4, and the show follows the sheet', () => {
  const steps = read('native/src/kit/Steps.js');
  assert.match(steps, /testID="kit-track-cues"/);
  assert.match(read('native/app/artist/kit-check.js'), /onCueCuts=\{\(\) => router\.push\('\/artist\/cues'\)\}/);
  const screen = read('native/app/artist/cues.js');
  assert.match(screen, /api\('\/api\/cue-sheets', \{ method: 'POST', accessToken, body \}\)/, 'saved through the website\'s own route');
  assert.match(screen, /sheetBody\(\{ trackHash, title: backing\.title, cues, kept: kept\.current \}\)/, 'handing back what the phone does not edit');
  assert.match(screen, /goBack\('\/artist\/kit-check'\)/, 'back goes to where the artist came from');
  assert.match(screen, /useEffect\(\(\) => \(\) => \{ pauseRef\.current\?\.\(\); \}, \[\]\)/, 'leaving stops the track');
  const consoleSrc = read('native/app/artist/console/[id].js');
  assert.match(consoleSrc, /<CueFollower key=\{trackHash \|\| 'none'\} cues=\{sheetCues\} mode=\{mode\} onTake=\{followCue\} delayMs=\{backing\.delayMs\} \/>/);
  // Neither screen subscribes to the playhead; the two small followers do.
  assert.doesNotMatch(consoleSrc, /useTrackPosition/);
  assert.doesNotMatch(screen, /useTrackPosition|transport\.positionS/);
  assert.match(read('native/src/cueFollow.js'), /const t = useTrackPosition\(\);/);
  // Following a cue never makes the director Manual: only a hand on a camera does.
  const follow = consoleSrc.slice(consoleSrc.indexOf('followRef.current = (role) =>'), consoleSrc.indexOf('const followCue'));
  assert.match(follow, /resolveCut\(/);
  assert.doesNotMatch(follow, /setMode\(/);
  // Since 2 Dec a cue asks the server's programme for the camera, as a
  // cue, which is what keeps the director on Auto (lib/program.js).
  assert.match(follow, /if \(!r\.refused && r\.role !== cut\) change\(\{ take: r\.role \}, 'cue'\)/, 'a cut to a camera that is not there is skipped');
  assert.match(follow, /if \(mode !== 'auto'\) return;/, 'and the sheet waits while a person is cutting');
});

test('a cue is written in the music\'s time, so it lands on the beat whichever earphones are worn', () => {
  assert.equal(musicMs(42000, 0), 42000, 'wired: the music is at the playhead');
  assert.equal(musicMs(42000, 180), 41820, 'Bluetooth: the music is that much behind it');
  assert.equal(musicMs(100, 180), 0);
  assert.equal(musicMs(42000, -5), 42000);
  assert.equal(musicMs('x', 'y'), 0);

  // Cued on Bluetooth earphones measured at 180 ms: the artist hears the
  // beat at 0:42.0 of the song when the playhead reads 42180.
  const cue = cueFor('close', musicMs(42180, 180));
  assert.equal(cue.timestamp_ms, 42000);
  // Played back on wired earphones: taken when the playhead reaches 42000.
  assert.equal(cueToTake({ cues: [cue], positionMs: musicMs(41900, 0), playing: true, last: -1 }).take, null);
  assert.equal(cueToTake({ cues: [cue], positionMs: musicMs(42000, 0), playing: true, last: -1 }).take, 'close');
  // Played back on Bluetooth at 250 ms: taken when the playhead reaches
  // 42250, which is when viewers hear 0:42.0 of the song.
  assert.equal(cueToTake({ cues: [cue], positionMs: musicMs(42200, 250), playing: true, last: -1 }).take, null);
  assert.equal(cueToTake({ cues: [cue], positionMs: musicMs(42250, 250), playing: true, last: -1 }).take, 'close');
  // And the mixer does send the track that far behind the playhead.
  assert.match(read('lib/audio/tracks.js'), /start: est - delaySamples/);
});
