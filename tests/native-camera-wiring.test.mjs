// The camera screen must publish through the capturer the device tests paid
// for, not around it. These read the source, because the pieces they guard
// are native: the real proof is a phone, and these stop the silent ways the
// wiring comes undone between builds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const session = read('../native/src/cameraSession.js');
const screen = read('../native/app/camera.js');

test('the camera session starts the tested capturer, with every option named', () => {
  const call = session.match(/LoudCamera\.start\(\{([^}]*)\}/s);
  assert.ok(call, 'the session still starts LoudCamera');
  const sent = [...call[1].matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
  for (const key of ['facing', 'fps', 'fpsRange', 'frameSource', 'mirrorOutput']) {
    assert.ok(sent.includes(key), `LoudCamera.start is missing ${key}: ${sent.join(', ')}`);
  }
});

test('the session uses the device-settled rules rather than its own', () => {
  assert.match(session, /facingCapability/, 'the running camera decides what it can do');
  assert.match(session, /resolveFrameRate/, 'the rate is held to what the lens advertises');
  assert.match(session, /mirrorRule/, 'the front camera flip comes from the rule settled on a phone');
  assert.match(session, /orientationPlan/, 'the picture is upright for the show orientation');
  // the capability read must never be what stops a camera publishing (25 Oct)
  const use = session.indexOf('this.capability = facingCapability');
  assert.ok(use > -1, 'the session reads the running camera capability');
  assert.match(session.slice(use, use + 400), /catch/, 'the capability read is wrapped so it cannot stop the camera');
});

test('the preview renders only once the publication and its track exist', () => {
  // LiveKit's VideoTrack reads trackRef.publication.track unguarded; this crashed the
  // spike on 14 Oct when a preview mounted before the publication existed.
  // Since 1 December the camera-only screen draws through the same
  // guarded component kit check uses (native/src/kit/KitCanvas.js).
  assert.ok(screen.includes('pub?.track'), 'the screen guards on the publication having a track');
  assert.match(screen, /<RoomFeed camera=\{\{ participant: session\.room\.localParticipant, publication: pub \}\}/, 'it renders the publication it checked');
  const feed = read('../native/src/kit/KitCanvas.js');
  assert.match(feed, /camera\?\.publication\?\.track && camera\?\.participant/, 'and the component checks again before it draws');
});

test('one camera owner at a time: the QR scanner only while unpaired', () => {
  const scanner = screen.match(/<CameraView[^>]*>/s);
  assert.ok(scanner, 'the scanner is still there');
  // The scanner is in the branch that returns when this device is not a
  // camera, and nowhere after it.
  const i = screen.indexOf('<CameraView');
  const gate = screen.lastIndexOf('if (!isCamera) {', i);
  assert.ok(gate > -1 && i - gate < 600, 'the scanner shows only when not joined');
  assert.equal(screen.indexOf('<CameraView', i + 1), -1, 'and there is only the one');
  assert.match(screen, /const isCamera = cam\.phase !== 'idle';/);
});
