// tests/kit-setup.test.mjs
// ─────────────────────────────────────────────────────────────
// Saved kit check setups.
//
// Korey, 1 Dec: "the ability to save all the settings made in kit
// check to be used for other shows. Save with editable name and
// date/time stamp."
// ─────────────────────────────────────────────────────────────

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SETUP_NAME_MAX, SETUPS_MAX, cleanSetupName, defaultSetupName, stampText, stampLine,
  normaliseCameraPrefs, DEFAULT_CAMERA_PREFS, normaliseSetup, newSetup, describeSetup,
  normaliseSetups, addSetup, renameSetup, removeSetup,
} from '../lib/kitSetup.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

const AT = new Date(2026, 11, 1, 11, 20).getTime();

const full = (over = {}) => ({
  id: 's1',
  name: 'Home studio, two cameras',
  nowMs: AT,
  camera: { facing: 'back', zoom: 1, flip: false, turned: false },
  cameras: { count: 2, openingCut: 'close' },
  sound: { preset: 'warm', reverb: 0.2 },
  track: { id: 't1', title: 'Korey - No Other Name', sha256: 'abc' },
  headphones: 'wired',
  delay: { ms: 86, at: AT - 1000 },
  ...over,
});

test('a name is editable, one line, and not too long', () => {
  assert.equal(cleanSetupName('  Church   hall,\n one phone  '), 'Church hall, one phone');
  assert.equal(cleanSetupName(''), '');
  assert.equal(cleanSetupName('   '), '');
  assert.equal(cleanSetupName(null), '');
  assert.equal(cleanSetupName('x'.repeat(200)).length, SETUP_NAME_MAX);
  // The box starts with something sensible, so Save works without typing.
  assert.equal(defaultSetupName({ place: 'Home studio', cameraCount: 2 }), 'Home studio, two cameras');
  assert.equal(defaultSetupName({ cameraCount: 1 }), 'My setup, one camera');
  assert.equal(defaultSetupName({ place: 'Church hall', cameraCount: 4 }), 'Church hall, 4 cameras');
  assert.equal(defaultSetupName(), 'My setup, one camera');
});

test('the date and time stamp reads the same on every phone', () => {
  assert.equal(stampText(AT), '1 Dec 2026, 11:20');
  assert.equal(stampLine(AT), 'Saved 1 Dec 2026, 11:20');
  assert.equal(stampText(new Date(2026, 0, 9, 7, 5).getTime()), '9 Jan 2026, 07:05');
  assert.equal(stampText(NaN), '');
  assert.equal(stampLine(undefined), '');
});

test('a setup holds every part of kit check, stamped when it was saved', () => {
  const s = newSetup(full());
  assert.equal(s.name, 'Home studio, two cameras');
  assert.equal(s.savedAt, AT);
  assert.deepEqual(s.camera, { facing: 'back', zoom: 1, flip: false, turned: false, fps: 30 });
  assert.deepEqual(s.cameras, { count: 2, openingCut: 'close' });
  assert.deepEqual(s.sound, { preset: 'warm', reverb: 0.2 }, 'sound settings are kept exactly as given');
  assert.equal(s.track.id, 't1');
  assert.equal(s.track.sha256, 'abc', 'the fingerprint is kept, so the track can be checked when it is cued again');
  assert.equal(s.headphones, 'wired');
  assert.deepEqual(s.delay, { ms: 86, at: AT - 1000 });

  // No name, no setup.
  assert.equal(newSetup(full({ name: '   ' })), null);
  assert.equal(newSetup(full({ id: '' })), null);
});

test('what is saved is listed in words, before saving and afterwards', () => {
  assert.deepEqual(describeSetup(newSetup(full())), [
    'Camera: back, 1.0x',
    '2 cameras and which one opens the show',
    'Your sound settings',
    'Track: Korey - No Other Name',
    'Headphone delay: 86 ms, wired',
  ]);
  const other = newSetup(full({
    camera: { facing: 'front', zoom: 2.5, flip: true, turned: true },
    cameras: { count: 1 }, sound: null, track: null, headphones: 'bluetooth', delay: null,
  }));
  assert.deepEqual(describeSetup(other), [
    'Camera: front, 2.5x, flipped, turned over',
    '1 camera',
    'No backing track',
    'Earphones: bluetooth',
  ]);
  const sheet = newSetup(full({ track: { id: 't1', title: 'Song', sha256: 'abc', cueSheetId: 'c1', cueSheetName: 'Album version' } }));
  assert.ok(describeSetup(sheet).includes('Track: Song, cue sheet Album version'));
  assert.deepEqual(describeSetup(null), []);
});

test('a setup read back from storage is checked like something a stranger wrote', () => {
  assert.equal(normaliseSetup(null), null);
  assert.equal(normaliseSetup('x'), null);
  assert.equal(normaliseSetup({ id: 's', name: 'ok' }), null, 'no date, no setup');
  const odd = normaliseSetup({
    id: 's', name: 'ok', savedAt: AT,
    camera: { facing: 'sideways', zoom: 'lots', flip: 'yes', turned: 0 },
    cameras: { count: -4, openingCut: 7 },
    sound: 'loud', track: { title: 'no id' }, headphones: 'tin cans', delay: { ms: 'late' },
  });
  assert.deepEqual(odd.camera, { facing: 'back', zoom: 1, flip: true, turned: false, fps: 30 });
  assert.deepEqual(odd.cameras, { count: 1, openingCut: null });
  assert.equal(odd.sound, null);
  assert.equal(odd.track, null);
  assert.equal(odd.headphones, null);
  assert.equal(odd.delay, null);
  // Zoom is held to something a camera could mean.
  assert.equal(normaliseCameraPrefs({ zoom: 0.2 }).zoom, 1);
  assert.equal(normaliseCameraPrefs({ zoom: 400 }).zoom, 10);
  assert.equal(normaliseCameraPrefs({ zoom: 1.26 }).zoom, 1.3);
  assert.deepEqual(DEFAULT_CAMERA_PREFS, { facing: 'back', zoom: 1, flip: false, turned: false, fps: 30 });
});

test('the list: newest first, no repeats, capped, and safe from bad rows', () => {
  let list = [];
  for (let i = 0; i < SETUPS_MAX + 3; i += 1) list = addSetup(list, newSetup(full({ id: `s${i}`, name: `Setup ${i}`, nowMs: AT + i * 1000 })));
  assert.equal(list.length, SETUPS_MAX, 'past the cap the oldest goes');
  assert.equal(list[0].name, `Setup ${SETUPS_MAX + 2}`, 'newest first');
  assert.ok(!list.some((s) => s.id === 's0'));

  // Saving the same id again replaces it rather than doubling it.
  const again = addSetup(list, newSetup(full({ id: list[3].id, name: 'Replaced', nowMs: AT + 99_000 })));
  assert.equal(again.length, SETUPS_MAX);
  assert.equal(again.filter((s) => s.id === list[3].id).length, 1);
  assert.equal(again[0].name, 'Replaced');

  assert.deepEqual(normaliseSetups('not a list'), []);
  assert.equal(normaliseSetups([null, { id: 'x' }, newSetup(full())]).length, 1);
  assert.equal(addSetup(list, null).length, SETUPS_MAX, 'adding nothing changes nothing');
});

test('rename keeps the date; an empty name changes nothing; delete removes one', () => {
  const list = addSetup(addSetup([], newSetup(full())), newSetup(full({ id: 's2', name: 'Church hall', nowMs: AT + 5000 })));
  const renamed = renameSetup(list, 's1', '  Front room  ');
  const s1 = renamed.find((s) => s.id === 's1');
  assert.equal(s1.name, 'Front room');
  assert.equal(s1.savedAt, AT, 'the stamp says when the settings were captured');
  assert.equal(renameSetup(list, 's1', '   ').find((s) => s.id === 's1').name, 'Home studio, two cameras');
  assert.equal(renameSetup(list, 'nobody', 'X').length, 2);

  const removed = removeSetup(list, 's1');
  assert.deepEqual(removed.map((s) => s.id), ['s2']);
  assert.equal(removeSetup(list, 'nobody').length, 2);
});

test('the cued track carries its name, fingerprint and earphone answer, so a setup can cue it again', async () => {
  const host = await import('../native/src/backingTrackHost.js');
  host.resetBackingTrackHost();
  host.setLoadedTrack({ trackId: 't1', fileRate: 44100, title: 'Song', rowHash: 'abc', headphones: 'wired' });
  let h = host.getBackingTrackHost();
  assert.deepEqual([h.title, h.rowHash, h.headphones], ['Song', 'abc', 'wired']);

  // Changing the answer tells the screens, once.
  let told = 0;
  const off = host.subscribeBackingTrackShape(() => { told += 1; });
  host.setTrackHeadphones('bluetooth');
  host.setTrackHeadphones('bluetooth');
  assert.equal(told, 1);
  assert.equal(host.getBackingTrackHost().headphones, 'bluetooth');
  off();

  // Unloading forgets all three; with no track there is no answer to change.
  host.setLoadedTrack({});
  h = host.getBackingTrackHost();
  assert.deepEqual([h.trackId, h.title, h.rowHash, h.headphones], [null, null, null, null]);
  host.setTrackHeadphones('wired');
  assert.equal(host.getBackingTrackHost().headphones, null);
  host.resetBackingTrackHost();
});

test('saving and using a setup, as the screen does it', () => {
  const store = code('native/src/kitSetups.js');
  assert.match(store, /AsyncStorage\.setItem\(KEY, JSON\.stringify\(next\)\); return true; \} catch \{ return false; \}/, 'the store says whether it reached storage');
  assert.match(store, /Crypto\.randomUUID\(\)/);

  const route = code('native/app/artist/kit-check.js');
  // "Saved" is only said outright when it will be there next time.
  assert.match(route, /setSetupNote\(r\.kept\s*\?/);
  // Using one puts each part back on its own, and names what it could not.
  const use = route.slice(route.indexOf('const applySetup'), route.indexOf('const goTo'));
  assert.match(use, /await saveCameraPrefs\(setup\.camera\)/);
  assert.match(use, /chooseOpeningCut\(setup\.cameras\.openingCut\)/);
  assert.match(use, /method: 'PUT', accessToken, body: \{ settings: setup\.sound \}/);
  assert.match(use, /await restoreHeadphoneDelay\(setup\.delay\)/);
  assert.match(use, /fetchTrack\(\{ id: setup\.track\.id, rowHash: setup\.track\.sha256, accessToken \}\)/);
  assert.match(use, /missed\.push\(/);
  assert.match(use, /setStepKey\(KIT_STEPS\[0\]\.key\)/, 'and then starts at step 1: a setup remembers settings, not tonight');

  const sheet = code('native/src/kit/Setups.js');
  assert.match(sheet, /maxLength=\{SETUP_NAME_MAX\}/);
  assert.match(sheet, /testID="kit-save-name"/);
  assert.match(sheet, /testID="kit-setup-rename"/);
  assert.match(sheet, /testID="kit-setup-delete-confirm"/, 'delete asks once more before it goes');
});
