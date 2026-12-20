// Cueing the cuts for a backing track on the phone, and the director
// following them in the show (Korey, 1 Dec, point 7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CUE_CAMERAS, CUE_ROLES, SAME_MOMENT_MS, MAX_CUES, cueClock, cueFor, addCue, removeCue, cueLine, cueCountLine,
  cueIndexAt, cueToTake, cuesFromSheet, sheetBody, cuesDiffer, musicMs,
} from '../lib/cueTake.js';
import { validateCueSheet, validateCue } from '../lib/cueSheetValidation.js';
import { showCues, editCue, cueExtras, cueProgramChange, CUE_LOOKS } from '../lib/cueTake.js';
import { cleanTechnique, newTechnique, techniqueChange, techniqueLabel, CUE_TECHNIQUE_KINDS, CUE_TECHNIQUE_TABS, CUE_ZOOM_STEPS } from '../lib/techniques.js';
import { cleanMove } from '../lib/cameraRemote.js';
import { applyProgramChange, normaliseProgram } from '../lib/program.js';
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
  assert.deepEqual(cueToTake({ cues, positionMs: 6000, playing: false, mode: 'auto', last: -1 }), { take: null, cue: null, index: -1 });
  // Manual: nothing is taken, and the cue is not marked as taken either,
  // so handing back to Auto picks up the cue in force at once.
  assert.deepEqual(cueToTake({ cues, positionMs: 6000, playing: true, mode: 'manual', last: 0 }), { take: null, cue: null, index: 0 });
  assert.deepEqual(cueToTake({ cues, positionMs: 6000, playing: true, mode: 'auto', last: 0 }), { take: 'close', cue: cues[1], index: 1 });
  // Already taken: not again a quarter of a second later.
  assert.deepEqual(cueToTake({ cues, positionMs: 6250, playing: true, mode: 'auto', last: 1 }), { take: null, cue: null, index: 1 });
  // Back to the start: the first cue is taken again when the track reaches it.
  assert.deepEqual(cueToTake({ cues, positionMs: 0, playing: true, mode: 'auto', last: 1 }), { take: null, cue: null, index: -1 });
  assert.deepEqual(cueToTake({ cues, positionMs: 1200, playing: true, mode: 'auto', last: -1 }), { take: 'main', cue: cues[0], index: 0 });
  // No sheet at all.
  assert.deepEqual(cueToTake({ cues: [], positionMs: 1200, playing: true, mode: 'auto', last: -1 }), { take: null, cue: null, index: -1 });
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
  assert.match(consoleSrc, /<CueFollower key=\{trackHash \|\| 'none'\} cues=\{sheetCues\} mode=\{directing\(program\) === 'cue' \? 'auto' : 'manual'\} onTake=\{\(\) => \{\}\} onCue=\{followCue\} delayMs=\{backing\.delayMs\} \/>/);
  // Neither screen subscribes to the playhead; the two small followers do.
  assert.doesNotMatch(consoleSrc, /useTrackPosition/);
  assert.doesNotMatch(screen, /useTrackPosition|transport\.positionS/);
  assert.match(read('native/src/cueFollow.js'), /const t = useTrackPosition\(\);/);
  // Following a cue never makes the director Manual: only a hand on a camera does.
  const follow = consoleSrc.slice(consoleSrc.indexOf('followRef.current = (cue) =>'), consoleSrc.indexOf('const followCue'));
  assert.match(follow, /resolveCut\(/);
  assert.doesNotMatch(follow, /setMode\(/);
  // Since 2 Dec a cue asks the server's programme for the camera, as a
  // cue, which is what keeps the director on Auto (lib/program.js).
  assert.match(follow, /if \(r\.refused\) return;/, 'a cut to a camera that is not there is skipped, with its technique and look');
  assert.match(follow, /if \(ask\.take \|\| ask\.look\) change\(ask, 'cue'\);/, 'asked as a cue');
  assert.match(follow, /if \(directing\(program\) !== 'cue' \|\| !cue\) return;/, 'and the sheet waits while a person is cutting, and outside a performance that was given to it');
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

// ── A technique and a look on a cue (Korey, 14 Dec 2026: "is the techniques included in the cue sheet too?") ──

const HARD_BOP = { kind: 'bop', preset: 'hard', direction: 'up-down', bpm: 96, durationMs: 8000 };
const LENS = { min: 1, max: 5 };

test('a cue can carry every technique the controller has, saved as the artist chose it', () => {
  assert.deepEqual([...CUE_TECHNIQUE_KINDS], ['size', 'zoom', 'pan', 'bop', 'dolly']);
  assert.deepEqual(CUE_TECHNIQUE_TABS.map((t) => t.key), [...CUE_TECHNIQUE_KINDS]);
  assert.deepEqual(cleanTechnique(HARD_BOP), HARD_BOP);
  assert.deepEqual(cleanTechnique({ kind: 'size', size: 'extreme', extra: 1 }), { kind: 'size', size: 'extreme' });
  assert.deepEqual(cleanTechnique({ kind: 'zoom', to: 2, durationMs: 6000 }), { kind: 'zoom', to: 2, durationMs: 6000 });
  assert.deepEqual(cleanTechnique({ kind: 'pan', direction: 'up', size: 'large', durationMs: 5000 }), { kind: 'pan', direction: 'up', size: 'large', durationMs: 5000 });
  assert.deepEqual(cleanTechnique({ kind: 'dolly', direction: 'out', durationMs: 8000 }), { kind: 'dolly', direction: 'out', durationMs: 8000 });
  // options that are missing or odd fall back to what the controller starts with; a kind nobody knows is nothing
  assert.deepEqual(cleanTechnique({ kind: 'bop', bpm: 9000, direction: 'sideways' }), { kind: 'bop', preset: 'standard', direction: 'left-right', bpm: 200, durationMs: 4000 });
  assert.equal(cleanTechnique({ kind: 'vertigo' }), null);
  assert.equal(cleanTechnique({ kind: 'size', size: 'giant' }), null);
  assert.equal(cleanTechnique({ kind: 'zoom', to: 0.2 }), null);
  assert.equal(cleanTechnique(null), null);
  // each kind starts with something sensible when first chosen
  for (const k of CUE_TECHNIQUE_KINDS) assert.deepEqual(cleanTechnique(newTechnique(k)), newTechnique(k), k);
  assert.ok(CUE_ZOOM_STEPS.includes(newTechnique('zoom').to));
  // in words, for the list of cues
  assert.equal(techniqueLabel(HARD_BOP), 'Hard bop, up and down, 96, 8 s');
  assert.equal(techniqueLabel({ kind: 'size', size: 'medium' }), 'Medium close-up');
  assert.equal(techniqueLabel({ kind: 'zoom', to: 2, durationMs: 6000 }), 'Zoom to 2.0x, 6 s');
  assert.equal(techniqueLabel({ kind: 'pan', direction: 'up', size: 'large', durationMs: 5000 }), 'Pan up, a lot, 5 s');
  assert.equal(techniqueLabel({ kind: 'dolly', direction: 'out', durationMs: 8000 }), 'Dolly, lens pulls back, 8 s');
  assert.equal(techniqueLabel(null), '');
});

test('when the cue fires, the technique becomes lens commands for the camera that is there', () => {
  // the same move a press on the controller would send, and one the server will carry
  const bop = techniqueChange(HARD_BOP, { limits: LENS, zoom: 2 });
  assert.deepEqual(bop.change, { move: { type: 'bop', direction: 'up-down', bpm: 96, strength: 1.5, durationMs: 8000, prepare: true } });
  assert.deepEqual(cleanMove(bop.change.move), bop.change.move);
  assert.deepEqual(techniqueChange({ kind: 'size', size: 'close' }, { limits: LENS, zoom: 1 }).change, { zoom: 2 });
  assert.deepEqual(techniqueChange({ kind: 'zoom', to: 3, durationMs: 4000 }, { limits: LENS, zoom: 1 }).change, { move: { type: 'zoom', to: 3, durationMs: 4000, easing: 'ease-in-out' } });
  assert.deepEqual(techniqueChange({ kind: 'dolly', direction: 'out', durationMs: 5000 }, { limits: LENS, zoom: 1 }).change, { move: { type: 'dolly', direction: 'out', durationMs: 5000, leadMs: 3000 } });
  // a shorter lens on the night: held inside it, or left out with the reason, never a wrong shot
  assert.equal(techniqueChange({ kind: 'zoom', to: 3, durationMs: 4000 }, { limits: { min: 1, max: 2 }, zoom: 1 }).change.move.to, 2);
  assert.match(techniqueChange({ kind: 'size', size: 'extreme' }, { limits: { min: 1, max: 2 }, zoom: 1 }).why, /stops at 2\.0x/);
  assert.match(techniqueChange({ kind: 'size', size: 'close' }, { limits: LENS, zoom: 2 }).why, /already there/);
  assert.equal(techniqueChange(HARD_BOP, { limits: { min: 1, max: 1 }, zoom: 1 }).change, null);
  assert.equal(techniqueChange({ kind: 'nope' }, { limits: LENS, zoom: 1 }).change, null);
});

test('a sheet keeps the technique and the look, and refuses one that is not real rather than dropping it', () => {
  const cue = { timestamp_ms: 4200, shot_type: 'closeUp', slot_role: 'close', technique: HARD_BOP, look: 'film' };
  assert.deepEqual(validateCue(cue), { valid: true, cue });
  assert.deepEqual(validateCue({ timestamp_ms: 4200, shot_type: 'closeUp', slot_role: 'close' }).cue, { timestamp_ms: 4200, shot_type: 'closeUp', slot_role: 'close' }, 'a plain cut is what it always was');
  assert.equal(validateCue({ ...cue, technique: { kind: 'vertigo' } }).valid, false, 'an artist who cued a move and got a plain cut would never know why');
  assert.equal(validateCue({ ...cue, look: 'sepia-ish' }).valid, false);
  assert.equal(validateCue({ timestamp_ms: 1, shot_type: 'wide', slot_role: 'broll', technique: HARD_BOP }).valid, false, 'a clip has no lens');
  assert.equal(validateCue({ timestamp_ms: 1, shot_type: 'wide', slot_role: 'broll', look: 'film' }).valid, false, 'and keeps its own colour');
  // the phone shows and changes them, and hands them back when it saves
  const sheet = { cues: [cue, { timestamp_ms: 100, shot_type: 'wide', slot_role: 'main' }] };
  const got = cuesFromSheet(sheet);
  assert.deepEqual(got.cues[1], cue);
  const body = sheetBody({ trackHash: 'a'.repeat(64), title: 'Song', cues: got.cues, kept: got.kept });
  assert.deepEqual(body.cues[1], cue);
  // a change of technique or look alone is a change to save
  assert.equal(cuesDiffer(got.cues, got.cues), false);
  assert.equal(cuesDiffer(got.cues, editCue(got.cues, 1, { look: 'mono' })), true);
  assert.equal(cuesDiffer(got.cues, editCue(got.cues, 0, { technique: { kind: 'size', size: 'medium' } })), true);
});

test('editing a cue: put a technique or a look on, change it, take it off', () => {
  const cues = [cueFor('main', 1000), cueFor('close', 5000)];
  let next = editCue(cues, 1, { technique: HARD_BOP });
  assert.deepEqual(next[1].technique, HARD_BOP);
  assert.equal(next[0].technique, undefined, 'only the cue that was asked');
  next = editCue(next, 1, { look: 'stage_warm' });
  assert.equal(cueExtras(next[1]), 'Hard bop, up and down, 96, 8 s · Stage warm');
  next = editCue(next, 1, { technique: { ...next[1].technique, bpm: 120 } });
  assert.equal(next[1].technique.bpm, 120);
  next = editCue(next, 1, { technique: null });
  assert.equal(next[1].technique, undefined);
  assert.equal(next[1].look, 'stage_warm', 'taking the technique off leaves the look');
  next = editCue(next, 1, { look: null });
  assert.deepEqual(next[1], cues[1]);
  assert.deepEqual(editCue(cues, 1, { technique: { kind: 'nope' }, look: 'nope' }), cues, 'nonsense leaves the cue as it was');
  assert.equal(cueExtras(cues[0]), '');
  // "No grade" is a look (the picture as the camera gives it); leaving the look alone is not having one
  assert.equal(CUE_LOOKS.find((l) => l.key === 'none').label, 'No grade');
});

test('following a cue: the cut and the look in one request, as a cue, and the show stays on Auto', () => {
  const cue = editCue([cueFor('close', 5000)], 0, { technique: HARD_BOP, look: 'film' })[0];
  assert.deepEqual(cueProgramChange(cue), { take: 'close', look: { camera: 'close', lut: 'film', strength: 1 } });
  assert.deepEqual(cueProgramChange(cueFor('main', 0)), { take: 'main' });
  assert.equal(cueProgramChange({ slot_role: 'broll' }), null);
  const before = { ...normaliseProgram(null), mode: 'auto' };
  const made = applyProgramChange(before, cueProgramChange(cue), { by: 'cue', now: 1000 });
  assert.ok(!made.refused);
  assert.deepEqual([made.program.cut, made.program.mode, made.program.by, made.program.looks.close], ['close', 'auto', 'cue', { lut: 'film', strength: 1 }]);
  // the whole cue comes back from cueToTake, so its technique goes with its cut
  const cues = [cueFor('main', 1000), cue];
  assert.deepEqual(cueToTake({ cues, positionMs: 5100, playing: true, mode: 'auto', last: 0 }).cue, cue);
  // a seek over several cues takes the one in force, and none of the moves that were skipped
  const three = [cueFor('main', 1000), editCue([cueFor('side', 3000)], 0, { technique: HARD_BOP })[0], cueFor('close', 5000)];
  assert.deepEqual(cueToTake({ cues: three, positionMs: 6000, playing: true, mode: 'auto', last: 0 }).cue, three[2]);
});

test('the device that plays the track follows the sheet: the phone, and now the website too', () => {
  // every cut of the sheet, including one the website gave an older moving shot, and 'wide' is the Main camera
  const sheet = { cues: [
    { timestamp_ms: 0, shot_type: 'wide', slot_role: 'wide' },
    { timestamp_ms: 2000, shot_type: 'pan', slot_role: 'close', motion: { direction: 'left' }, technique: HARD_BOP },
    { timestamp_ms: 4000, shot_type: 'wide', slot_role: 'broll', clip_id: 'c1' },
  ] };
  assert.deepEqual(showCues(sheet).map((c) => [c.timestamp_ms, c.slot_role, Boolean(c.technique)]), [[0, 'main', false], [2000, 'close', true]]);
  assert.deepEqual(showCues(null), []);
  // the phone: its own lens for its own camera, the server for a paired one
  const phone = read('native/app/artist/console/[id].js');
  assert.match(phone, /setSheetCues\(showCues\(r\.data\?\.sheet\)\)/);
  assert.match(phone, /techniqueChange\(cue\.technique, \{ limits: s\.zoomLimits\(\), zoom: s\.shot\?\.zoom \?\? 1 \}\)/);
  assert.match(phone, /body: \{ action: 'control', role: r\.role, technique: cue\.technique, via: 'cue', audio: soundRef\.current\?\.now\(\) \|\| undefined \}/);
  assert.match(phone, /camerasInRoom\(room\)\.find\(\(c\) => c\.identity === me\)\?\.role/, 'which cut is this phone\'s own, when a paired phone is Main');
  assert.match(read('native/src/cueFollow.js'), /if \(r\.take\) \{ if \(onCue\) onCue\(r\.cue\); else onTake\(r\.take\); \}/);
  // the phone's cue screen: a technique and a look on each cut
  const screen = read('native/app/artist/cues.js');
  assert.match(screen, /<CueExtrasEditor cue=\{c\} id=\{String\(i\)\} onChange=\{\(patch\) => \{ setCues\(editCue\(cues, i, patch\)\); setNote\(null\); \}\} \/>/);
  assert.match(screen, /testID=\{`cue-edit-\$\{i\}`\}/);
  const editor = read('native/src/CueExtrasEditor.js');
  for (const id of ['cue-tech-none-', 'cue-tech-', 'cue-size-', 'cue-zoom-to-', 'cue-pan-', 'cue-bop-', 'cue-bop-bpm-', 'cue-dolly-', 'cue-look-keep-', 'cue-look-']) assert.ok(editor.includes(id), id);
  // the server: the artist's own camera of that kind that is here, and the technique made for its lens
  const route = read('app/api/camfeed/pair/route.js');
  assert.match(route, /\.eq\('created_by', userId\)\.eq\('role', role\)\.is\('revoked_at', null\)\.not\('used_at', 'is', null\)/, 'only the signed-in artist\'s own cameras');
  assert.match(route, /row = \(found\.data \|\| \[\]\)\.find\(\(p\) => isPresentPairing\(p\)\) \|\| null;/);
  assert.match(route, /techniqueChange\(body\.technique, \{ limits: device\.limits, zoom: device\.zoom \?\? 1 \}\)/);
  assert.match(route, /if \(!made\.change\) return NextResponse\.json\(\{ ok: true, skipped: made\.why \|\| 'nothing to do' \}\);/, 'a move the lens cannot do is not an error the show hears about');
  // the website: the board follows when this computer plays the track, and only then
  const board = read('components/artist/StudioBoard.jsx');
  assert.match(board, /active: Boolean\(live && !publish\.elsewhere && nodes\)/);
  assert.match(board, /if \(ask\.take \|\| ask\.look\) change\(ask, 'cue'\);/);
  assert.match(board, /if \(cue\.technique && cam\.identity\.startsWith\('camfeed-'\)\)/, 'a technique is for a phone\'s lens');
  assert.match(board, /onCueSheetChange=\{setCueSheet\}/);
  const hook = read('lib/board/useCueFollow.js');
  assert.match(hook, /cueToTake\(\{ cues, positionMs: musicMs\(at, getDelayMs\(\)\), playing, mode: getMode\(\), last \}\)/);
  assert.match(read('lib/board/useProgramme.js'), /const change = useCallback\(\(what, as = by\) =>/);
  // and its cue editor sets them
  const web = read('components/CueEditorPanel.jsx');
  for (const id of ['cue-technique', 'cue-look', 'cue-extras-line']) assert.ok(web.includes(id), id);
  assert.match(web, /activeCue\.slot_role !== 'broll' &&/);
});
