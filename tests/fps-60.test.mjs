// 60 frames a second in the artist's camera settings, on phones that
// can hold it (Korey, 1 Dec).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { smoothChoices, steadyFps, normaliseFps, resolveFrameRate, SMOOTH_FPS, FRAME_RATE_DEFAULT } from '../lib/camera/frameRate.js';
import { normaliseCameraPrefs, normaliseSetup } from '../lib/kitSetup.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('60 is offered wherever the lens advertises it, and marked when it may dip', () => {
  // A fixed 60: offered, and it will not dip.
  assert.deepEqual(smoothChoices([[15, 30], [30, 30], [60, 60]]), { choices: [30, 60], floats: false });
  // 60 inside 30 to 60: offered, with a warning that it may dip.
  assert.deepEqual(smoothChoices([[15, 30], [30, 30], [30, 60]]), { choices: [30, 60], floats: true });
  // 60 only inside 15 to 60: offered since 13 Dec ("bring back the choice of 30 or 60 FPS"), and marked as one that may dip.
  assert.deepEqual(smoothChoices([[15, 30], [15, 60]]), { choices: [30, 60], floats: true });
  // Tops out at 30, reports nothing, or reports nonsense: 30 only.
  assert.deepEqual(smoothChoices([[15, 30], [30, 30]]), { choices: [30], floats: false });
  assert.deepEqual(smoothChoices(null), { choices: [30], floats: false });
  assert.deepEqual(smoothChoices([['a', 'b'], null]), { choices: [30], floats: false });
  // The shape the camera module reports ranges in, as objects.
  assert.deepEqual(smoothChoices([{ lower: 60, upper: 60 }]).choices, [30, 60]);
});

test('a saved 60 is run as 60 only on a lens that offers it', () => {
  const back = [[30, 30], [60, 60]]; const front = [[15, 30], [30, 30]]; const wide = [[15, 60]];
  assert.equal(steadyFps(60, back), 60);
  assert.equal(steadyFps(60, front), 30, 'swapped to a lens that cannot: 30, not an error');
  assert.equal(steadyFps(60, wide), 60, 'since 13 Dec a lens that advertises 60 inside a wide range is offered it, marked as one that may dip, so it is run');
  assert.equal(resolveFrameRate(steadyFps(60, wide), wide).exact, false);
  assert.equal(steadyFps(30, back), 30);
  assert.equal(steadyFps(undefined, back), 30);
  assert.equal(steadyFps(24, back), 30, 'the artist chooses between two, not from a list');
  // What the camera is then asked for is a rate it advertises exactly.
  assert.equal(resolveFrameRate(steadyFps(60, back), back).fps, 60);
  assert.equal(resolveFrameRate(steadyFps(60, back), back).exact, true);
  assert.equal(resolveFrameRate(steadyFps(60, front), front).fps, 30);
});

test('the choice is saved with the rest of the camera settings, and anything odd is 30', () => {
  assert.equal(SMOOTH_FPS, 60); assert.equal(FRAME_RATE_DEFAULT, 30);
  assert.equal(normaliseFps(60), 60);
  assert.equal(normaliseFps('60'), 60);
  for (const odd of [undefined, null, 0, 59, 120, 'fast', NaN]) assert.equal(normaliseFps(odd), 30);
  assert.equal(normaliseCameraPrefs({ fps: 60 }).fps, 60);
  assert.equal(normaliseCameraPrefs({}).fps, 30);
  assert.equal(normaliseCameraPrefs({ fps: 240 }).fps, 30);
  // A saved setup carries it, and a setup from before this is read as 30.
  const setup = (camera) => normaliseSetup({ id: 's1', name: 'Front room', savedAt: 1, camera });
  assert.equal(setup({ facing: 'back', fps: 60 }).camera.fps, 60);
  assert.equal(setup({ facing: 'back' }).camera.fps, 30);
});

test('it is wired from kit check through to the show, and drawn only when there is a choice', () => {
  const controls = read('native/src/kit/CameraControls.js');
  // 13 Dec: the choice is drawn on every camera that is running; 60 is faint with the reason where the lens has none.
  assert.match(controls, /SMOOTH_OFFER\.map\(\(f\) =>/);
  assert.match(controls, /disabled=\{!rates\.choices\.includes\(f\)\}/);
  assert.match(controls, /testID="kit-fps-none"/);
  // and on a phone that is a camera only, and from the controller
  assert.match(read('native/app/camera.js'), /onFps=\{\(fps\) => pairedCamera\.setFps\(fps\)\}/);
  assert.match(read('native/src/pairedCameraController.js'), /frameRate: state\.fps, steadyRate: true,/);
  assert.match(read('components/artist/board/CameraRemote.jsx'), /send\(\{ fps: f \}\)/);
  assert.match(controls, /const showRates = Boolean\(onFps\) && cameraHasRates\(full, rates\);/);
  assert.match(controls, /testID=\{`kit-fps-\$\{f\}`\}/);
  const session = read('native/src/cameraSession.js');
  assert.match(session, /this\.steadyRate \? steadyFps\(this\.frameRateWanted, ranges\) : this\.frameRateWanted/);
  assert.match(session, /maxBitrate: fr\.fps > 30 \? 4_500_000 : 3_000_000/, '60 fps is sent with more data, as before');
  const rehearsal = read('native/src/rehearsalRoom.js');
  assert.match(rehearsal, /frameRate: fps,\s+steadyRate: true,/);
  assert.match(rehearsal, /\[enabled, accessToken, facing, orientation, flip, fps\]/, 'a new rate reopens the camera, like a new lens');
  assert.match(read('native/app/artist/kit-check.js'), /fps: prefs\.fps,/);
  assert.match(read('native/src/ownCamera.js'), /frameRate: prefs\?\.fps \?\? 30,\s+steadyRate: true,/);
  assert.match(read('native/src/cameraPrefs.js'), /next\.fps === prefs\.fps/);
});
