// tests/old-app.test.mjs
// ─────────────────────────────────────────────────────────────
// 1 December: Korey cued a track and got a red error box:
// "Received 2 arguments, but 1 was expected", naming a source file.
//
// The screens had updated by themselves, as they are meant to. The app
// underneath was still the one from before 30 November, whose track
// loader took one value where the new screens pass two. Nothing was
// broken; the two were out of step, and the app said so in the worst
// possible way. These tests pin the better way: say it in words first,
// and never let a cue throw at the screen.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

test('the app knows when it is older than its screens, by the functions it is missing', () => {
  const wrapper = code('native/modules/loud-camera/index.js');
  const list = wrapper.match(/const NEWEST_AUDIO = \[([^\]]*)\]/);
  assert.ok(list, 'there is a list of the newest audio functions');
  const names = list[1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
  assert.ok(names.length >= 1);
  assert.match(wrapper, /export const audioAppIsCurrent = \(\) => NEWEST_AUDIO\.every\(has\)/);

  // Every name on the list is a function the phone's module really has,
  // or the check would call a current app out of date.
  const mod = code('native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudCameraModule.kt');
  for (const name of names) assert.match(mod, new RegExp(`AsyncFunction\\("${name}"\\)`), `${name} exists on the phone`);
});

test('loading a track on an older app is a sentence, and loading never throws at a screen', () => {
  const wrapper = code('native/modules/loud-camera/index.js');
  const fn = wrapper.slice(wrapper.indexOf('export async function loadBackingTrack'), wrapper.indexOf('export function setBackingTrack'));
  // Checked BEFORE the phone is called with a value it may not take.
  const guard = fn.indexOf('if (!audioAppIsCurrent()) return { ok: false, error: OLD_APP_MESSAGE, outdated: true }');
  const call = fn.indexOf('native.loadBackingTrack(');
  assert.ok(guard > 0 && call > guard);
  assert.match(fn, /catch \(e\) \{\s*return \{ ok: false, error: String\(e\?\.message \|\| e\) \};/);

  // The message is for an artist: no file names, no argument counts.
  const message = wrapper.match(/export const OLD_APP_MESSAGE = '([^']*)'/)[1];
  assert.match(message, /older version of the app/);
  assert.match(message, /Install the newest version/);
  assert.ok(!/argument|index\.js|native|module/i.test(message));

  // The hook passes that sentence through as it is.
  assert.match(code('native/src/trackController.js'), /if \(r\?\.outdated\) return refuse\(r\.error\);/);

  // And the cue itself is wrapped: whatever goes wrong inside it ends
  // under the buttons, with the "getting the track" state cleared.
  const studio = code('native/app/settings/studio.js');
  const cue = studio.slice(studio.indexOf('async function cueTrack'), studio.indexOf('async function cueSteps'));
  assert.match(cue, /try \{\s*await cueSteps\(row, headphones\);\s*\} catch \(e\) \{/);
  assert.match(cue, /setCueing\(null\);\s*\}\s*$/);
});

test('the three audio screens say it before anything is pressed', () => {
  const notice = code('native/src/OldAppNotice.js');
  assert.match(notice, /if \(audioAppIsCurrent\(\)\) return null;/, 'nothing is drawn on a current app');
  assert.match(notice, /OLD_APP_MESSAGE/);
  assert.match(code('native/app/settings/studio.js'), /<OldAppNotice \/>/);
  assert.match(code('native/app/settings/audio.js'), /<OldAppNotice \/>/);
  // Kit check: on the microphone step and before a headphone sync.
  assert.match(code('native/src/kit/Steps.js'), /<OldAppNotice dark \/>/);
  assert.match(code('native/src/kit/SyncHeadphones.js'), /<OldAppNotice dark \/>/);
});
