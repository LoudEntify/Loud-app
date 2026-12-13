// tests/camera-remote.test.mjs — a paired camera, set from the controller
// (lib/cameraRemote.js).
//
// Korey, 8 Dec 2026: "the control of the mobile device from the desktop."
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanRemoteChange, mergeRemote, cleanRemote, cleanDeviceState, sameDeviceState, remoteSteps, reportOf, controlView } from '../lib/cameraRemote.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const PHONE = { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 } };

test('a request is only what means something; anything else is dropped', () => {
  assert.deepEqual(cleanRemoteChange({ zoom: 2.04, facing: 'front', flip: true, turned: false, extra: 'x' }), { zoom: 2, facing: 'front', flip: true, turned: false });
  assert.deepEqual(cleanRemoteChange({ zoom: 99 }), null, 'no phone zooms that far');
  assert.deepEqual(cleanRemoteChange({ zoom: '2' }), null, 'a number, not a string');
  assert.deepEqual(cleanRemoteChange({ facing: 'sideways' }), null);
  assert.deepEqual(cleanRemoteChange({ flip: 'yes' }), null);
  assert.equal(cleanRemoteChange(null), null);
});

test('each change moves the count on by one, and keeps what was asked before', () => {
  const a = mergeRemote(null, { zoom: 2 });
  assert.deepEqual(a, { remote: { zoom: 2, seq: 1 }, changed: true });
  const b = mergeRemote(a.remote, { flip: true });
  assert.deepEqual(b.remote, { zoom: 2, flip: true, seq: 2 });
  const none = mergeRemote(b.remote, { nonsense: 1 });
  assert.equal(none.changed, false); assert.deepEqual(none.remote, b.remote, 'a request with nothing in it changes nothing');
  assert.equal(mergeRemote({ seq: 'x', zoom: 2 }, { zoom: 3 }).remote.seq, 1, 'a stored count that is not a count starts again');
});

test('a different lens starts wide: the zoom asked of the old lens is not carried to the new one', () => {
  const back = mergeRemote(null, { facing: 'back', zoom: 3 }).remote;
  const front = mergeRemote(back, { facing: 'front' }).remote;
  assert.equal(front.zoom, undefined);
  assert.equal(mergeRemote(back, { facing: 'front', zoom: 1.2 }).remote.zoom, 1.2, 'unless a zoom is asked with it');
});

test('the phone applies each change once', () => {
  const r = { seq: 3, zoom: 2 };
  assert.deepEqual(remoteSteps(r, 2, PHONE), { seq: 3, steps: [{ do: 'zoom', zoom: 2 }] });
  assert.deepEqual(remoteSteps(r, 3, { ...PHONE, zoom: 1.5 }), { seq: 3, steps: [] }, 'already applied: a zoom moved on the phone since is left alone');
  assert.deepEqual(remoteSteps(null, 3, PHONE), { seq: 3, steps: [] });
  assert.deepEqual(remoteSteps({ zoom: 2 }, 0, PHONE), { seq: 0, steps: [] }, 'no count, no request');
});

test('the lens goes first, then the turn, then the zoom, held inside what the lens can do', () => {
  const s = remoteSteps({ seq: 1, facing: 'front', flip: true, turned: true, zoom: 1.2 }, 0, PHONE);
  assert.deepEqual(s.steps, [{ do: 'lens', facing: 'front', flip: true }, { do: 'turn', turned: true }, { do: 'zoom', zoom: 1.2 }]);
  assert.deepEqual(remoteSteps({ seq: 1, zoom: 9 }, 0, PHONE).steps, [{ do: 'zoom', zoom: 5 }], 'held at the lens\'s most');
  assert.deepEqual(remoteSteps({ seq: 1, zoom: 0.5 }, 0, { ...PHONE, zoom: 2 }).steps, [{ do: 'zoom', zoom: 1 }], 'and at its least');
  assert.deepEqual(remoteSteps({ seq: 1, zoom: 1, facing: 'back' }, 0, PHONE).steps, [], 'asked for what it already is: nothing to do, and the count still moves');
  assert.equal(remoteSteps({ seq: 1, zoom: 1, facing: 'back' }, 0, PHONE).seq, 1);
  assert.deepEqual(remoteSteps({ seq: 1, flip: true }, 0, PHONE).steps, [{ do: 'lens', facing: 'back', flip: true }], 'a mirror alone keeps the lens');
});

test('the phone\'s report is checked as if a stranger wrote it, and written only when it changes', () => {
  assert.deepEqual(cleanDeviceState({ zoom: 1.26, facing: 'back', flip: false, turned: true, limits: { min: 1, max: 5 }, seq: 4, secret: 'x' }), { zoom: 1.3, facing: 'back', flip: false, turned: true, limits: { min: 1, max: 5 }, seq: 4 });
  assert.equal(cleanDeviceState({ zoom: 400 }), null);
  assert.equal(cleanDeviceState({ limits: { min: 5, max: 1 } }), null, 'a range that is upside down is not a range');
  assert.equal(cleanDeviceState('zoom'), null);
  assert.equal(sameDeviceState({ zoom: 1, facing: 'back' }, { facing: 'back', zoom: 1.04 }), true);
  assert.equal(sameDeviceState({ zoom: 1 }, { zoom: 2 }), false);
  assert.deepEqual(reportOf(PHONE, 2), { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 }, seq: 2, v: 2 });
});

test('the board shows what the phone is doing, and "sent" until the phone has done what was asked', () => {
  const settled = controlView({ device: { ...PHONE, zoom: 2, seq: 3 }, remote: { seq: 3, zoom: 2 } });
  assert.deepEqual(settled, { supported: true, settled: true, zoom: 2, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 }, canZoom: true, fps: 30, canSmooth: false, techniques: false, note: null });
  // 30 or 60 frames a second (13 Dec): asked like any other setting, and offered only where the phone says its lens has it
  assert.deepEqual(cleanRemoteChange({ fps: 60 }), { fps: 60 }); assert.equal(cleanRemoteChange({ fps: 120 }), null);
  const smooth = controlView({ device: { ...PHONE, fps: 30, rates: [30, 60], seq: 3, v: 2 }, remote: { seq: 4, fps: 60, fpsSeq: 4 } });
  assert.deepEqual([smooth.fps, smooth.canSmooth, smooth.settled], [60, true, false]);
  const asked60 = mergeRemote({ seq: 3 }, { fps: 60 }).remote;
  assert.deepEqual(asked60, { fps: 60, seq: 4, fpsSeq: 4 });
  assert.deepEqual(remoteSteps(asked60, 3, { ...PHONE, fps: 30 }).steps, [{ do: 'fps', fps: 60 }]);
  assert.deepEqual(remoteSteps(mergeRemote({ seq: 3 }, { fps: 30 }).remote, 3, { ...PHONE, fps: 30 }).steps, [], 'already at that rate: the camera is not restarted');
  // Changed back to 30 on the phone itself, then the controller asks for a zoom: the camera is not restarted to 60 again.
  const later = mergeRemote(asked60, { zoom: 2 }).remote;
  assert.deepEqual(remoteSteps(later, 4, { ...PHONE, fps: 30 }).steps, [{ do: 'zoom', zoom: 2 }]);
  assert.equal(controlView({ device: { ...PHONE, fps: 30, rates: [30, 60], seq: 4, v: 2 }, remote: later }).fps, 30, 'and the board shows the rate the phone is at, not an old request');
  const waiting = controlView({ device: { ...PHONE, seq: 3 }, remote: { seq: 4, zoom: 2.5 } });
  assert.equal(waiting.settled, false); assert.equal(waiting.zoom, 2.5, 'the value asked for, marked as sent');
  const old = controlView({ device: null, remote: null });
  assert.equal(old.supported, false, 'an app from before this reports nothing and is not offered controls');
  assert.equal(controlView({ device: { zoom: 1, facing: 'front', limits: { min: 1, max: 1 }, seq: 0 } }).canZoom, false, 'a lens with no range has no zoom to offer');
});

test('the migration adds two columns, has a rollback, and leaves the table closed', () => {
  const up = read('supabase/migrations/20261208190000_camfeed_remote.sql');
  const down = read('supabase/rollbacks/20261208190000_camfeed_remote.sql');
  assert.match(up, /alter table public\.camfeed_pairings add column if not exists remote jsonb;/);
  assert.match(up, /alter table public\.camfeed_pairings add column if not exists device_state jsonb;/);
  assert.doesNotMatch(up.replace(/^--.*$/gm, ''), /create policy|grant |disable row level security/i);
  assert.match(up, /notify pgrst, 'reload schema';/); assert.match(down, /notify pgrst, 'reload schema';/);
  assert.match(down, /drop column if exists remote;/); assert.match(down, /drop column if exists device_state;/);
});

test('the pairing route: control is the artist\'s own cameras only, a redeemed pairing only, and says plainly when it cannot', () => {
  const route = read('app/api/camfeed/pair/route.js');
  const at = route.indexOf("if (action === 'control')"); const block = route.slice(at, route.indexOf("if (action === 'migrate')", at));
  assert.ok(at > route.indexOf('const auth = await verifySession(request);'), 'only after the caller has signed in');
  assert.match(block, /\.eq\('id', body\.id\)\s*\.eq\('created_by', userId\)/, 'read by id and owner together');
  assert.match(block, /\.update\(\{ remote: merged\.remote \}\)\.eq\('id', row\.id\)\.eq\('created_by', userId\)/, 'and written the same way');
  assert.match(block, /!row \|\| row\.revoked_at \|\| !row\.used_at/, 'a code nobody used, or a camera that was removed, cannot be set');
  assert.match(block, /mergeRemote\(row\.remote, body\.change\)/);
  assert.match(block, /status: 404/); assert.match(block, /status: 400/); assert.match(block, /status: 409/);
  assert.match(route, /remote: cleanRemote\(row\.remote\),\s*device: cleanDeviceState\(row\.device_state\),/, 'the list says what was asked and what the phone reports');
});

test('the check-in: the report is taken only from a device that proved itself, cleaned, and written only when it changed', () => {
  const route = read('app/api/camfeed/session/route.js');
  const proved = route.indexOf("return NextResponse.json({ error: 'Not paired' }, { status: 403 });");
  const taken = route.indexOf('const report = cleanDeviceState(reported);');
  assert.ok(proved > 0 && taken > proved, 'nothing from the body is stored before the secret is checked');
  assert.match(route, /const reportChanged = Boolean\(report\) && !sameDeviceState\(report, pairing\.device_state\);/);
  assert.match(route, /\.\.\.\(reportChanged \? \{ device_state: report \} : \{\}\)/);
  assert.match(route, /remote: cleanRemote\(pairing\.remote\),/, 'and the request is handed back with the room and the token');
});

test('the phone is built with the remote rules, and the board and Settings both offer the controls', () => {
  assert.match(read('native/src/pairedCamera.js'), /rules: \{ cleanPairCode, credentialFrom, cameraLinkStep, remoteSteps, reportOf, dollyCue \}/);
  const controller = read('native/src/pairedCameraController.js');
  assert.match(controller, /appliedSeq = seq;[\s\S]{0,160}for \(const s of steps\)/, 'marked as done before it is carried out, so a lens that will not open is not retried all show');
  for (const f of ['components/artist/StudioBoard.jsx', 'components/settings/DevicesSettingsScreen.jsx']) assert.match(read(f), /<CameraRemote pairing=/, f);
  const remote = read('components/artist/board/CameraRemote.jsx');
  assert.match(remote, /action: 'control', id: pairing\.id, change/);
  assert.match(remote, /if \(!view\.supported\) return/, 'a phone that reports nothing is not offered controls it would ignore');
});

