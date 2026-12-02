// Korey, 2 Dec, points 3, 5 and 11: the controller. One page with what
// viewers see, every camera, and a preview of the camera picked with
// the look being tried; on the phone beside the performer screen, on the
// website for a laptop, which can also add a camera.
//
// The pages themselves are walked in a browser:
//   scripts/screen-harness/run.mjs section R        the phone's
//   scripts/screen-harness/liveroom/control-run.mjs the website's
// These hold what must stay true of how they are wired.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyProgramChange, lookFor } from '../lib/program.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a look being tried is not on air until it is published', () => {
  // The preview draws `trying`; the programme is untouched until Take or
  // Use this look sends a change. This is the change each one sends.
  const before = applyProgramChange(null, { take: 'main' }).program;
  const trying = { lut: 'mono', strength: 0.5 };
  assert.deepEqual(lookFor(before, 'close', null), { lut: 'none', strength: 1 }, 'nothing has been published by trying');
  const used = applyProgramChange(before, { look: { camera: 'close', ...trying } }, { by: 'controller' });
  assert.equal(used.program.cut, 'main', 'Use this look does not cut');
  assert.deepEqual(lookFor(used.program, 'close', null), trying);
  const taken = applyProgramChange(before, { take: 'close', look: { camera: 'close', ...trying } }, { by: 'controller' });
  assert.equal(taken.program.cut, 'close'); assert.deepEqual(taken.program.looks.close, trying);
  assert.equal(taken.program.seq, before.seq + 1, 'Take with a look tried is one change, so viewers never see the camera without it');
  assert.equal(taken.program.mode, 'manual'); assert.equal(taken.program.by, 'controller');
});

test('the phone has the controller beside the performer screen', () => {
  const c = read('native/app/artist/console/[id].js');
  assert.match(c, /<ControllerPage/);
  assert.match(c, /pagingEnabled/);
  assert.match(c, /contentOffset=\{\{ x: screenW, y: 0 \}\}/, 'the console opens on the performer screen, with the controller to its left');
  assert.match(c, /onMomentumScrollEnd=\{\(e\) => setPage\(e\.nativeEvent\.contentOffset\.x < screenW \/ 2 \? 'control' : 'perform'\)\}/, 'a swipe to the right brings the controller in');
  assert.match(c, /testID="open-controller"/, 'and there is a button for anyone who does not find the swipe');
  assert.match(c, /\{page === 'control' \? \(\s*<ControllerPage/, 'the controller draws its cameras only while it is in front');
  assert.match(c, /\{page === 'perform' \? <Stage /, 'and so does the performer screen: a phone never draws both');
  assert.match(c, /scrollEnabled=\{!sheet && kb\.cover === 0\}/, 'the pages do not move under a sheet or the keyboard');
  assert.match(c, /<Screen dark keyboard=\{false\}>/, 'the picture is not squeezed when the keyboard opens');
});

test('the phone\'s controller has the three things on one page and publishes through the programme', () => {
  const p = read('native/src/console/ControllerPage.js');
  for (const id of ['control-program', 'control-preview', 'control-feed-', 'control-take', 'control-use-look', 'control-look-', 'control-transition-', 'control-director']) assert.ok(p.includes(id), `it has ${id}`);
  assert.match(p, /<CameraView key=\{`preview-\$\{previewCam\.identity\}`\} camera=\{previewCam\} look=\{trying\}/, 'the preview is its own view of the camera, wearing the look being tried');
  assert.match(p, /if \(changedLook\) what\.look = \{ camera: previewRole, \.\.\.trying \};/);
  assert.match(p, /change\(\{ look: \{ camera: previewRole, \.\.\.trying \} \}, by\)/);
  assert.match(p, /change\(\{ transition: \{ type \} \}, by\)/);
  assert.doesNotMatch(p, /api\(/, 'it has no way to the server of its own: everything is the programme\'s change');
});

test('the website\'s controller sends no picture or sound and changes the show through the same door', () => {
  const w = read('components/artist/ControlScreen.jsx');
  assert.doesNotMatch(w, /getUserMedia|useArtistPublish|publishTrack/, 'it never opens a camera or a microphone');
  assert.match(w, /\/api\/token\?room=/, 'it joins the room the way a viewer does');
  assert.match(w, /identity=\$\{encodeURIComponent\(`controller-/, 'under a name that is not a performer\'s or a camera\'s');
  assert.match(w, /api\(`\/api\/artist\/shows\/\$\{showId\}\/program`, \{ method: 'POST', accessToken, body: \{ \.\.\.what, by: 'controller' \} \}\)/);
  assert.match(w, /body: \{ v: 2, healthy:/, 'its heartbeat carries no camera');
  assert.match(w, /createProgramStage\(/, 'what viewers see is drawn by the stage a viewer\'s page uses');
  for (const id of ['control-program', 'control-preview', 'control-feeds', 'control-take', 'control-use-look', 'control-strength', 'control-transition-length', 'control-add-camera', 'control-add-this-computer']) assert.ok(w.includes(id), `it has ${id}`);
  assert.match(w, /action: 'invite', role, slot, context: 'show', show_id: showId, room: show\?\.room_name/, 'a camera added from here is added to this show');
  assert.match(w, /nextCameraRole\(sendingRoles\)/, 'as the next camera the show does not already have');
  assert.match(read('app/artist/control/[id]/page.js'), /<ControlScreen showId=\{params\.id\} \/>/);
  assert.match(read('components/artist/ConsoleScreen.jsx'), /href=\{`\/artist\/control\/\$\{showId\}`\}/, 'and the website\'s console links to it');
});
