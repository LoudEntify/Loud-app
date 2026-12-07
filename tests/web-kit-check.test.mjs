// tests/web-kit-check.test.mjs — Kit Check on the website is the phone's
// six-step walk, with what a computer adds.
//
// Korey, 7 Dec 2026: "Kit check does not include the backing track,
// earphone calibration and other full mobile app kitcheck settings that
// we have on the mobile app. The web app should include this." And from
// the brief the same day: "ability to choose sound card and camera from
// web browser."
//
// The screen is read as text here (it needs a camera to run; the artist
// end-to-end suite walks it in a browser with a fake one). What this file
// holds is the shape: the same steps and the same verdict rules as the
// phone, the pilot's sound desk in step 4, the devices to choose, and the
// one sound chain a show inherits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KIT_STEPS } from '../lib/kitSteps.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const screen = read('components/artist/KitCheckScreen.jsx');
const code = screen.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const page = read('app/artist/kit-check/page.js');
const css = read('app/viewer.css');

test('the steps and the verdict are the shared rules the phone uses, not a second copy', () => {
  assert.match(code, /from '\.\.\/\.\.\/lib\/kitSteps\.js'/);
  for (const name of ['kitStepStates', 'summaryRows', 'goLiveVerdict', 'sendingTiles', 'nextStep', 'previousStep']) assert.ok(code.includes(name), `${name} comes from lib/kitSteps.js`);
  assert.deepEqual(KIT_STEPS.map((s) => s.key ?? s), ['camera', 'cameras', 'mic', 'track', 'phone', 'ready']);
  for (const step of ['camera', 'cameras', 'mic', 'track', 'phone', 'ready']) {
    assert.ok(code.includes(`step === '${step}'`), `step "${step}" is drawn`);
    assert.ok(code.includes(`data-testid="kit-step-${step}"`), `step "${step}" can be found by a test`);
  }
});

test('step 4 is the backing track and the earphones: the answer, and the pilot sound desk with calibration', () => {
  const at = code.indexOf("{step === 'track' && ("); const end = code.indexOf("{step === 'phone' && (");
  assert.ok(at > 0 && end > at);
  const block = code.slice(at, end);
  assert.match(block, /<AudioDeckPanel/, 'the sound desk (backing track, delay calibration, vocal chain, cues, set list)');
  assert.match(block, /showPhase="soundcheck"/, 'in the phase that shows the monitor and the calibration');
  assert.match(block, /onSyncDelayChange/, 'the delay the artist settles on is what the summary reports');
  assert.match(block, /kit-earphones-/, 'wired or Bluetooth is asked');
  assert.match(block, /kit-output-select/, 'and where the sound plays can be chosen');
  assert.match(read('components/AudioDeckPanel.jsx'), /onSyncDelayChange\?\.\(|onSyncDelayChange\(/, 'the desk reports the delay');
});

test('the camera, the microphone (sound card) and the speakers are chosen on this screen and remembered', () => {
  assert.match(code, /from '\.\.\/\.\.\/lib\/deviceChoice\.js'/);
  for (const id of ['kit-camera-select', 'kit-mic-select', 'kit-output-select']) assert.ok(code.includes(`'${id}'`), id);
  assert.match(code, /writeChoice\(/, 'a choice is kept for the show and for the next visit');
  assert.match(code, /enumerateDevices/);
  assert.match(code, /devicechange/, 'plugging a sound card in is noticed without a reload');
});

test('one sound chain: Kit Check builds it through the host, and the show takes it over', () => {
  assert.match(code, /ensureAudioGraph\(/, 'built through lib/audioHost, so a second screen never opens a second microphone');
  assert.match(code, /createPilotAudioTrack\(\{[^}]*deviceId/, 'on the chosen sound card');
  assert.match(code, /leavingForShow/, 'kept when the artist goes on to the console');
  assert.match(code, /releaseAudioHost\(/, 'and let go when they simply leave');
});

test('more cameras: a panel to add one, the list of what is paired, and a way to remove one. No page to get lost on', () => {
  assert.match(code, /<AddCamera/);
  assert.match(code, /action: 'revoke'/);
  assert.match(code, /action: 'list'/);
  assert.doesNotMatch(code, /href="\/camera"/, 'the link that was a 404');
});

test('nothing in the walk stops a show: a failed check warns, and the save and the console are always offered', () => {
  const at = code.indexOf("{step === 'ready' && (");
  assert.ok(at > 0);
  const block = code.slice(at);
  assert.match(block, /data-testid="kit-save"/);
  assert.match(block, /data-testid="kit-to-console"/);
  assert.doesNotMatch(block, /data-testid="kit-(save|to-console)"[^>]*disabled/, 'neither is ever disabled');
  assert.doesNotMatch(code, /data-testid="kit-next"[^>]*disabled/, 'Next is never held back by a check');
});

test('the walk wears the live look and its own rules stay inside it', () => {
  assert.match(page, /<ViewerShell[^>]*\blive\b/);
  const rules = css.slice(css.indexOf('.v-kit')).split('}').map((r) => r.split('{')[0].trim()).filter((s) => /\.v-kit|\.v-mark|\.v-meter|\.v-switch/.test(s));
  assert.ok(rules.length > 10, 'the Kit Check rules are there');
  assert.match(css, /\.v-kit \.control-btn/, 'the pilot desk\'s buttons are given an edge here');
});

test('a Settings button sits on the walk, as it does on the phone', () => {
  assert.match(code, /href="\/settings"[^>]*data-testid="kit-settings"/);
});
