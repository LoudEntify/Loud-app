// tests/camera-link.test.mjs
// ─────────────────────────────────────────────────────────────
// A device that has joined as a camera, and nothing else.
//
// Korey, 1 Dec: "When I click add camera, the added camera device should
// default to a camera only mode without access to other settings, while
// the main device has all the settings. This role assignment makes
// camera pairing easy. Once a device pairs as a camera and it is not the
// main device, the only thing we should be able to see on the app is the
// camera view, and any other related setting for the camera on that
// view e.g flip, rotate, zoom."
//
// The rules are lib/cameraLink.js. The machine that follows them is
// native/src/pairedCameraController.js, which imports nothing and is
// run here against a pretend server and a pretend camera.
// ─────────────────────────────────────────────────────────────

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as rules from '../lib/cameraLink.js';
import { flipOverrideFor } from '../lib/camera/facing.js';
import { createPairedCamera } from '../native/src/pairedCameraController.js';

const {
  ADDED_CAMERA_ROLES, MAX_CAMERAS, nextCameraRole, CAMERAS_FULL_LINE, cameraTitle, cleanPairCode,
  CAMERA_JOBS, cameraChoices, firstCameraChoice, MAIN_MOVES_LINE,
  spacedCode, credentialFrom, cameraLinkStep, cameraBadge,
} = rules;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
const settle = () => new Promise((r) => setTimeout(r, 0));

test('the person chooses which camera a device becomes: Main, Close or Side', () => {
  assert.deepEqual(CAMERA_JOBS.map((j) => j.role), ['wide', 'close', 'side']);
  assert.deepEqual(CAMERA_JOBS.map((j) => j.label), ['Main', 'Close', 'Side']);
  // nothing connected: all three can be chosen
  assert.deepEqual(cameraChoices([]).map((c) => c.taken), [false, false, false]);
  // a connected camera's job is marked and cannot be chosen again
  assert.deepEqual(cameraChoices(['close']).map((c) => [c.role, c.taken]), [['wide', false], ['close', true], ['side', false]]);
  // the room calls a Main camera 'main'; the pairing calls it 'wide'. Both mark Main as held
  assert.equal(cameraChoices(['main'])[0].taken, true);
  assert.equal(cameraChoices(['wide'])[0].taken, true);
  assert.equal(cameraChoices(['wide'])[0].title, 'Main camera');
  assert.deepEqual(cameraChoices(undefined).map((c) => c.taken), [false, false, false]);
  // On a phone, which is the main camera itself: Close, then Side, then Main.
  assert.equal(firstCameraChoice([], { mainHere: true }), 'close');
  assert.equal(firstCameraChoice(['close'], { mainHere: true }), 'side');
  assert.equal(firstCameraChoice(['close', 'side'], { mainHere: true }), 'wide');
  assert.equal(firstCameraChoice([]), 'close', 'a phone unless told otherwise');
  // On a computer, which is the controller's desk: the first phone is offered as Main.
  assert.equal(firstCameraChoice([], { mainHere: false }), 'wide');
  assert.equal(firstCameraChoice(['wide'], { mainHere: false }), 'close');
  assert.equal(firstCameraChoice(['main', 'close'], { mainHere: false }), 'side');
  assert.equal(firstCameraChoice(['wide', 'close', 'side'], { mainHere: false }), null, 'every camera is held');
  assert.match(MAIN_MOVES_LINE, /second angle/);
});

test('the older rule still stands for callers that do not ask: the next free of Close, Side', () => {
  assert.deepEqual([...ADDED_CAMERA_ROLES], ['close', 'side']);
  assert.equal(MAX_CAMERAS, 3);
  assert.equal(nextCameraRole([]), 'close');
  assert.equal(nextCameraRole(['close']), 'side');
  assert.equal(nextCameraRole(['side']), 'close', 'a job that was given up is given out again');
  assert.equal(nextCameraRole(['close', 'side']), null);
  assert.equal(nextCameraRole(undefined), 'close');
  assert.equal(nextCameraRole([null, 'main']), 'close', 'the main device is never one of these');
  assert.match(CAMERAS_FULL_LINE, /^You have a Main, a Close and a Side camera/);
  assert.equal(cameraTitle('close'), 'Close camera');
  assert.equal(cameraTitle('side'), 'Side camera');
  assert.equal(cameraTitle(null), 'Camera');
});

test('a code can be scanned or typed, however it is typed', () => {
  assert.equal(cleanPairCode('abc 2k9'), 'ABC2K9');
  assert.equal(cleanPairCode(' ABC-2K9 '), 'ABC2K9');
  assert.equal(cleanPairCode('https://loudentify.app/cam/pair?code=ABC2K9'), 'ABC2K9');
  assert.equal(cleanPairCode('https://loudentify.app/cam/pair?code=abc2k9&x=1'), 'ABC2K9');
  assert.equal(cleanPairCode(''), '');
  assert.equal(cleanPairCode('ab'), '', 'too short to be a code');
  assert.equal(cleanPairCode(null), '');
  assert.equal(cleanPairCode('x'.repeat(40)), '');
  assert.equal(spacedCode('ABC2K9'), 'ABC 2K9');
  assert.equal(spacedCode('AB'), 'AB');
});

test('what a device remembers is a pairing and its secret, or nothing', () => {
  assert.deepEqual(credentialFrom({ pairingId: 'p1', deviceSecret: 's', token: 't' }), { pairingId: 'p1', deviceSecret: 's' });
  assert.equal(credentialFrom({ pairingId: null, deviceSecret: null }), null);
  assert.equal(credentialFrom(undefined), null);
});

const pass = (over = {}) => ({ ok: true, status: 200, data: { supported: true, revoked: false, token: 't2', url: 'wss://x', room: 'rehearsal-u1', role: 'close', context: 'rehearsal', generation: 1, ...over } });

test('each answer from the server is one of four things to do', () => {
  const link = { room: 'rehearsal-u1', generation: 1 };
  // Same room, same generation: stay, and keep the fresh pass.
  const stay = cameraLinkStep(link, pass());
  assert.equal(stay.action, 'stay');
  assert.equal(stay.pass.token, 't2');

  // The artist went live: follow them.
  const move = cameraLinkStep(link, pass({ room: 'show-42', generation: 2, context: 'show' }));
  assert.equal(move.action, 'move');
  assert.deepEqual([move.pass.room, move.pass.context, move.pass.generation], ['show-42', 'show', 2]);
  // A new generation alone is also a move.
  assert.equal(cameraLinkStep(link, pass({ generation: 2 })).action, 'move');

  // Removed on the main device, the show over, or no longer paired: stop, and forget.
  for (const answer of [pass({ revoked: true }), pass({ ended: true }), { ok: false, status: 403, data: { error: 'Not paired' } }]) {
    const stop = cameraLinkStep(link, answer);
    assert.equal(stop.action, 'stop');
    assert.equal(stop.forget, true);
    assert.ok(stop.line.length > 10);
  }
  assert.match(cameraLinkStep(link, pass({ revoked: true })).line, /removed on the main device/);
  assert.match(cameraLinkStep(link, pass({ ended: true })).line, /show has ended/);

  // A request that failed is never a reason to stop sending.
  for (const answer of [null, undefined, { ok: false, status: 500, data: null }, { ok: false, status: 0 }, { ok: true, status: 200, data: { supported: false } }, { ok: true, status: 200, data: {} }]) {
    assert.equal(cameraLinkStep(link, answer).action, 'wait');
  }
});

test('the badge says rehearsal, on air, or not sending', () => {
  assert.deepEqual(cameraBadge({ context: 'show', sending: true }), { kind: 'live', text: 'ON AIR' });
  assert.equal(cameraBadge({ context: 'rehearsal', sending: true }).text, 'REHEARSAL');
  assert.equal(cameraBadge({ context: 'show', sending: false }).text, 'NOT SENDING');
});

// ── The machine, against a pretend server and camera ───────────

function rig(over = {}) {
  const log = [];
  const stored = { value: over.stored ?? null };
  let answer = over.session ?? pass();
  let redeem = over.redeem ?? { ok: true, status: 200, data: { token: 't1', url: 'wss://x', room: 'rehearsal-u1', role: 'close', context: 'rehearsal', pairingId: 'p1', deviceSecret: 's1', generation: 1 } };
  let open = 0;
  const timers = new Map(); let nextId = 1;
  const sessions = [];
  const cam = createPairedCamera({
    api: async (path, { body } = {}) => {
      log.push(['api', path, body]);
      if (over.offline?.()) throw new Error('offline');
      return path === '/api/camfeed/session' ? answer : redeem;
    },
    makeSession: (o) => {
      const s = {
        o, shot: { zoom: o.zoom || 1 }, turned: o.turned,
        start: async () => { await settle(); if (over.cameraFails?.()) throw new Error('The camera would not open.'); open += 1; log.push(['open', o.room, o.facing, o.flip, o.orientation]); o.onEvent('published'); },
        stop: async () => { await settle(); if (s.started) open -= 1; log.push(['close', o.room]); },
        setZoom: async (z) => { s.shot = { zoom: Math.min(3, z) }; return { ok: true, zoom: s.shot.zoom }; },
        setTurned: async (t) => { s.turned = t; log.push(['turn', t]); },
        move: async (m, cue) => { log.push(['move', m.type, m.direction ?? m.to]); if (over.move) return over.move(m, cue, s); if (m.type === 'zoom') s.shot = { zoom: Math.min(3, m.to) }; return { ok: true, zoom: s.shot.zoom, refused: false }; },
        zoomLimits: () => ({ min: 1, max: 3, digital: false }),
        frameRates: () => ({ choices: over.rates || [30, 60], floats: false, now: o.frameRate || 30 }),
      };
      const start = s.start; s.start = async () => { await start(); s.started = true; };
      sessions.push(s);
      return s;
    },
    storage: { get: async () => stored.value, set: async (c) => { stored.value = c; }, clear: async () => { stored.value = null; } },
    rules: over.rules || rules, flipFor: flipOverrideFor,
    timers: { set: (fn) => { const id = nextId++; timers.set(id, fn); return id; }, clear: (id) => timers.delete(id) },
  });
  return {
    cam, log, stored, timers,
    openCount: () => open,
    nudge: async () => { sessions.at(-1)?.o.onEvent('nudge', null); await settle(); await settle(); await settle(); },
    setAnswer: (a) => { answer = a; },
    setRedeem: (r) => { redeem = r; },
    tick: async () => { for (const fn of [...timers.values()]) await fn(); await settle(); await settle(); },
  };
}

test('joining with a code: the camera opens, the credential is kept, and it starts asking', async () => {
  const r = rig();
  const res = await r.cam.join('abc 2k9');
  assert.deepEqual(res, { ok: true, error: null });
  const s = r.cam.get();
  assert.deepEqual([s.phase, s.role, s.context, s.sending], ['live', 'close', 'rehearsal', true]);
  assert.deepEqual(s.limits, { min: 1, max: 3, digital: false });
  assert.deepEqual(r.stored.value, { pairingId: 'p1', deviceSecret: 's1' });
  assert.deepEqual(r.log.find((l) => l[0] === 'api'), ['api', '/api/camfeed/pair', { code: 'ABC2K9' }]);
  assert.equal(r.timers.size, 1, 'one timer asking the server');
  assert.equal(r.openCount(), 1);
  // A camera on a stand sends no sound.
  assert.equal(r.cam.session().o.withAudio, false);
});

test('a bad code is said in words and nothing opens', async () => {
  const r = rig({ redeem: { ok: false, status: 410, data: { error: 'That pairing code has expired. Generate a new one.' } } });
  assert.equal((await r.cam.join('ab')).ok, false, 'not a code at all: the server is not asked');
  assert.equal(r.log.length, 0);
  const res = await r.cam.join('ABC2K9');
  assert.equal(res.ok, false);
  assert.match(res.error, /expired/);
  assert.deepEqual([r.cam.get().phase, r.cam.get().error], ['idle', 'That pairing code has expired. Generate a new one.']);
  assert.equal(r.openCount(), 0);
  assert.equal(r.timers.size, 0);
  assert.equal(r.stored.value, null);
});

test('when the artist goes live the camera follows them into the show', async () => {
  const r = rig();
  await r.cam.join('ABC2K9');
  await r.tick();
  assert.equal(r.log.filter((l) => l[0] === 'open').length, 1, 'same room: nothing restarts');

  r.setAnswer(pass({ room: 'show-42', generation: 2, context: 'show' }));
  await r.tick();
  const opens = r.log.filter((l) => l[0] === 'open').map((l) => l[1]);
  assert.deepEqual(opens, ['rehearsal-u1', 'show-42']);
  assert.equal(r.openCount(), 1, 'the rehearsal camera was closed before the show one opened');
  const closeAt = r.log.findIndex((l) => l[0] === 'close');
  const reopenAt = r.log.findIndex((l) => l[0] === 'open' && l[1] === 'show-42');
  assert.ok(closeAt > -1 && closeAt < reopenAt, 'close, then open');
  assert.deepEqual([r.cam.get().context, r.cam.get().phase, r.cam.get().sending], ['show', 'live', true]);

  // And it does not move again for the same answer.
  await r.tick();
  assert.equal(r.log.filter((l) => l[0] === 'open').length, 2);
});

test('removed on the main device, or the show over: it stops and is no longer a camera', async () => {
  for (const [answer, words] of [[pass({ revoked: true }), /removed on the main device/], [pass({ ended: true }), /show has ended/], [{ ok: false, status: 403, data: {} }, /no longer paired/]]) {
    const r = rig();
    await r.cam.join('ABC2K9');
    r.setAnswer(answer);
    await r.tick();
    assert.equal(r.cam.get().phase, 'idle');
    assert.match(r.cam.get().line, words);
    assert.equal(r.openCount(), 0);
    assert.equal(r.stored.value, null, 'the credential is thrown away');
    assert.equal(r.timers.size, 0, 'and it stops asking');
  }
});

test('a request that fails never stops a camera that is sending', async () => {
  let offline = false;
  const r = rig({ offline: () => offline });
  await r.cam.join('ABC2K9');
  offline = true;
  await r.tick(); await r.tick();
  assert.deepEqual([r.cam.get().phase, r.cam.get().sending], ['live', true]);
  assert.equal(r.openCount(), 1);
  assert.deepEqual(r.stored.value, { pairingId: 'p1', deviceSecret: 's1' });
});

test('the four controls: lens and Flip restart in the same room, zoom and a half turn do not', async () => {
  const r = rig();
  await r.cam.join('ABC2K9');
  await r.cam.setZoom(2);
  assert.equal(r.cam.get().zoom, 2);
  assert.equal(r.log.filter((l) => l[0] === 'open').length, 1, 'zoom does not restart');

  await r.cam.setLens({ facing: 'front' });
  let last = r.log.filter((l) => l[0] === 'open').at(-1);
  assert.deepEqual(last, ['open', 'rehearsal-u1', 'front', 'auto', 'portrait']);
  assert.equal(r.cam.get().zoom, 1, 'a new lens starts wide');

  await r.cam.setLens({ flip: true });
  last = r.log.filter((l) => l[0] === 'open').at(-1);
  assert.deepEqual(last, ['open', 'rehearsal-u1', 'front', 'off', 'portrait'], 'Flip on a front lens is "off"');
  assert.equal(r.openCount(), 1);

  // Rotate: a quarter turn each press, four ways round.
  const seen = [];
  for (let i = 0; i < 4; i += 1) { await r.cam.rotate(); seen.push(`${r.cam.get().orientation}${r.cam.get().turned ? '+turned' : ''}`); }
  assert.deepEqual(seen, ['landscape', 'portrait+turned', 'landscape+turned', 'portrait']);
  assert.equal(r.openCount(), 1, 'never two cameras open');
  assert.equal(r.cam.get().phase, 'live');
});

test('changing lens three times quickly leaves one camera open, the last one asked for', async () => {
  const r = rig();
  await r.cam.join('ABC2K9');
  const a = r.cam.setLens({ facing: 'front' });
  const b = r.cam.setLens({ facing: 'back' });
  const c = r.cam.setLens({ facing: 'front' });
  await Promise.all([a, b, c]);
  assert.equal(r.openCount(), 1);
  assert.equal(r.cam.session().o.facing, 'front');
});

test('closed and opened again, it is still a camera; stopped, it is not', async () => {
  // The app was closed on a device that had joined.
  const r = rig({ stored: { pairingId: 'p1', deviceSecret: 's1' }, session: pass({ room: 'show-42', context: 'show', generation: 2 }) });
  assert.equal(await r.cam.resume(), true);
  assert.deepEqual([r.cam.get().phase, r.cam.get().context], ['live', 'show']);
  assert.equal(r.log.filter((l) => l[0] === 'open').at(-1)[1], 'show-42', 'straight into wherever the artist is now');
  assert.equal(r.log.some((l) => l[1] === '/api/camfeed/pair'), false, 'no code is needed a second time');
  assert.equal(r.timers.size, 1);

  // Stop being a camera.
  await r.cam.stop({ forget: true });
  assert.equal(r.cam.get().phase, 'idle');
  assert.equal(r.stored.value, null);
  assert.equal(r.openCount(), 0);
  assert.equal(r.timers.size, 0);
  assert.equal(await r.cam.resume(), false, 'and it does not come back as one');

  // Nothing stored: an ordinary device.
  assert.equal(await rig().cam.resume(), false);
  // Stored, but the pairing was removed while the app was closed.
  const gone = rig({ stored: { pairingId: 'p1', deviceSecret: 's1' }, session: pass({ revoked: true }) });
  assert.equal(await gone.cam.resume(), false);
  assert.equal(gone.stored.value, null);
  assert.match(gone.cam.get().line, /removed/);
});

test('a camera that will not open says so, keeps its place, and can try again', async () => {
  let fails = true;
  const r = rig({ cameraFails: () => fails });
  const res = await r.cam.join('ABC2K9');
  assert.equal(res.ok, false);
  assert.deepEqual([r.cam.get().phase, r.cam.get().error], ['failed', 'The camera would not open.']);
  assert.deepEqual(r.stored.value, { pairingId: 'p1', deviceSecret: 's1' }, 'still paired: the code was used');
  fails = false;
  assert.equal(await r.cam.retry(), true);
  assert.deepEqual([r.cam.get().phase, r.cam.get().sending], ['live', true]);
});

// ── How the screens are wired ──────────────────────────────────

test('the camera-only screen has the picture, four controls and one way out', () => {
  const screen = code('native/app/camera.js');
  assert.match(screen, /<CameraControls/, 'the same controls kit check step 1 uses');
  assert.match(code('native/src/kit/Steps.js'), /<CameraControls/);
  assert.match(screen, /BackHandler\.addEventListener\('hardwareBackPress', \(\) => true\)/, 'the back button does nothing while it is a camera');
  assert.match(screen, /testID="camera-stop"/);
  assert.match(screen, /testID="camera-stop-confirm"/, 'and stopping asks once more');
  assert.match(screen, /testID="camera-code"/, 'the code can be typed');
  // No way to anything else: no settings, no tabs, no router.push.
  assert.ok(!/router\.push\(/.test(screen), 'nothing on this screen leads elsewhere');
  assert.ok(!/FRAME_RATE_CHOICES|settings/.test(screen));
  // The app opens as the camera when it is one.
  assert.match(code('native/app/index.js'), /router\.replace\(\(await deviceIsCamera\(\)\) \? '\/camera' : '\/discover'\)/);
  // The countdown's Cameras button used to open this screen on the MAIN
  // device, which offered to turn the artist's own phone into a camera
  // for somebody else. It opens their own cameras now.
  assert.match(code('native/app/artist/countdown/[id].js'), /router\.push\(`\/artist\/kit-check\?show=\$\{id\}&step=cameras`\)/);
  assert.match(code('native/app/artist/kit-check.js'), /const asked = STEP_KEYS\.includes\(stepParam\) \? stepParam : null;/);
  // And a device with no account can reach it.
  assert.match(code('native/app/login.js'), /testID="login-join-camera"/);
  // One paired camera for the app.
  assert.equal((code('native/src/pairedCamera.js').match(/createPairedCamera\(/g) || []).length, 1);
});

test('Add camera offers Main, Close and Side, and the main device brings its cameras into the show', () => {
  const add = code('native/src/kit/AddCamera.js');
  assert.match(add, /firstCameraChoice\(rolesSending, \{ mainHere: true \}\)/, 'this phone is the main camera, so Close is chosen first');
  assert.match(add, /cameraChoices\(rolesSending\)/);
  assert.match(add, /testID=\{`kit-add-choice-\$\{c\.role\}`\}/);
  assert.match(add, /action: 'invite', role, context: 'rehearsal'/);
  assert.match(add, /action: 'revoke', id: old\.id, unused: true/, 'changing the choice withdraws the unused code, never a camera');
  assert.match(add, /\(rolesSending \|\| \[\]\)\.includes\(role === 'wide' \? 'main' : role\)/, 'it closes by itself when the camera arrives');
  assert.match(code('native/app/artist/kit-check.js'), /<AddCamera accessToken=\{accessToken\} rolesSending=\{rolesSending\} onDone=\{backToSteps\} \/>/);

  // Until 1 December nothing in the app pointed paired cameras at the show.
  const own = code('native/src/ownCamera.js');
  assert.match(own, /action: 'migrate', show_id: showId/);
  const join = own.indexOf("'/api/performer/join-show'");
  const migrate = own.indexOf("action: 'migrate'");
  assert.ok(join > -1 && migrate > join, 'after the main device has been let into the show');
});

// ── Set from the controller (lib/cameraRemote.js), Korey 8 Dec 2026 ──
// "the control of the mobile device from the desktop."
import { remoteSteps, reportOf } from '../lib/cameraRemote.js';

// The phone as it is built from 8 Dec: the link rules plus the two remote ones (native/src/pairedCamera.js).
const remoteRig = (over = {}) => rig({ ...over, rules: { ...rules, remoteSteps, reportOf } });
const plainRig = (over = {}) => rig(over);
const withRemote = (remote, over = {}) => ({ ...pass(over), data: { ...pass(over).data, remote } });

test('a paired camera reports what it is doing with each check-in, once it is sending', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234'); await r.tick();
  const sent = r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').at(-1)[2];
  assert.deepEqual(sent.state, { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 3 }, seq: 0, fps: 30, rates: [30, 60], v: 2 });
  assert.equal(sent.pairingId, 'p1'); assert.equal(sent.deviceSecret, 's1', 'and still proves who it is');
});

test('the controller zooms the phone: applied at the next check-in, once, and a zoom moved on the phone afterwards is left alone', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  r.setAnswer(withRemote({ seq: 1, zoom: 2 }));
  await r.tick();
  assert.equal(r.cam.get().zoom, 2, 'the zoom asked for');
  assert.equal(r.log.filter((l) => l[0] === 'open').length, 1, 'a zoom does not restart the camera');
  await r.cam.setZoom(1.5);          // the person holding the phone moves it
  await r.tick();                    // the same request arrives again
  assert.equal(r.cam.get().zoom, 1.5, 'the request is not applied a second time');
  const sent = r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').at(-1)[2];
  assert.equal(sent.state.seq, 1, 'and the phone says which request it has carried out');
  r.setAnswer(withRemote({ seq: 2, zoom: 9 }));
  await r.tick();
  assert.equal(r.cam.get().zoom, 3, 'a zoom past what the lens can do stops at its most');
});

test('the controller changes lens, mirror and turn: the camera restarts in the same room and keeps sending', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  r.setAnswer(withRemote({ seq: 1, facing: 'front', turned: true }));
  await r.tick();
  const s = r.cam.get();
  assert.equal(s.facing, 'front'); assert.equal(s.turned, true); assert.equal(s.phase, 'live'); assert.equal(s.sending, true);
  assert.equal(r.openCount(), 1, 'one camera open, not two');
  assert.deepEqual(r.log.filter((l) => l[0] === 'open').at(-1).slice(1, 3), ['rehearsal-u1', 'front']);
  assert.ok(r.log.some((l) => l[0] === 'turn' && l[1] === true));
});

test('a camera removed on the main device still stops, whatever the controller last asked', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  r.setAnswer({ ok: true, status: 200, data: { supported: true, revoked: true, remote: { seq: 5, zoom: 2 } } });
  await r.tick();
  assert.equal(r.cam.get().phase, 'idle'); assert.equal(r.openCount(), 0);
});

test('an app without these rules checks in exactly as before', async () => {
  const r = plainRig();
  await r.cam.join('ABC234');
  r.setAnswer(withRemote({ seq: 1, zoom: 2 }));
  await r.tick();
  const sent = r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').at(-1)[2];
  assert.deepEqual(sent, { pairingId: 'p1', deviceSecret: 's1' });
  assert.equal(r.cam.get().zoom, 1);
});

test('a tap on the shoulder: the phone checks in at once instead of waiting for its timer', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  const before = r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').length;
  r.setAnswer(withRemote({ seq: 1, zoom: 2 }));
  await r.nudge();
  assert.ok(r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').length > before, 'it asked the server without a tick of the timer');
  assert.equal(r.cam.get().zoom, 2, 'and did what was asked');
});

test('a move is performed once: a push in, a pan, a bop, by the phone\'s own lens', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  r.setAnswer(withRemote({ seq: 1, move: { type: 'zoom', to: 1.5, durationMs: 4000 }, moveSeq: 1 }));
  await r.tick();
  assert.deepEqual(r.log.filter((l) => l[0] === 'move'), [['move', 'zoom', 1.5]]);
  assert.equal(r.cam.get().zoom, 1.5, 'the phone knows where the push in left its zoom');
  await r.tick(); await r.tick();
  assert.equal(r.log.filter((l) => l[0] === 'move').length, 1, 'the same request arriving again is not performed again');
  r.setAnswer(withRemote({ seq: 2, move: { type: 'pan', direction: 'left', durationMs: 3000 }, moveSeq: 2 }));
  await r.tick();
  r.setAnswer(withRemote({ seq: 3, move: { type: 'bop', direction: 'left-right', bpm: 120, durationMs: 4000 }, moveSeq: 3 }));
  await r.tick();
  assert.deepEqual(r.log.filter((l) => l[0] === 'move').slice(1), [['move', 'pan', 'left'], ['move', 'bop', 'left-right']]);
  // A later setting does not replay the last move.
  r.setAnswer(withRemote({ seq: 4, flip: true, move: { type: 'bop', direction: 'left-right', bpm: 120, durationMs: 4000 }, moveSeq: 3 }));
  await r.tick();
  assert.equal(r.log.filter((l) => l[0] === 'move').length, 3);
});

test('a tap that lands while a check-in is on its way is not lost: one more check-in follows', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  const count = () => r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').length;
  const before = count();
  const first = r.cam.poll();          // a check-in leaves
  r.setAnswer(withRemote({ seq: 1, zoom: 2 }));
  await r.nudge();                     // the controller's request is stored, and the tap arrives, while it is still out
  await first; await r.nudge();
  assert.ok(count() >= before + 2, 'a second check-in followed the first');
  assert.equal(r.cam.get().zoom, 2, 'and brought the request');
});


// ── Techniques (lib/techniques.js), Korey 13 Dec 2026 ──
import { dollyCue } from '../lib/techniques.js';

test('a move the camera cannot do is said, with the request it belongs to, at the next check-in', async () => {
  const r = rig({ rules: { ...rules, remoteSteps, reportOf, dollyCue }, move: async (m, cue, s) => (m.type === 'pan' ? { ok: false, zoom: s.shot.zoom, refused: true, reason: 'at frame edge: the picture cannot move left any further' } : { ok: true, zoom: s.shot.zoom, refused: false, reason: 'Moved in to 1.5x first, to have room for the bop.' }) });
  await r.cam.join('ABC234');
  r.setAnswer(withRemote({ seq: 1, move: { type: 'pan', direction: 'left', durationMs: 3000, prepare: true }, moveSeq: 1 }));
  await r.tick(); await r.tick();
  assert.deepEqual(r.cam.get().note, { seq: 1, text: 'Not done: at frame edge: the picture cannot move left any further' });
  const sent = r.log.filter((l) => l[0] === 'api' && l[1] === '/api/camfeed/session').at(-1)[2];
  assert.deepEqual([sent.state.note, sent.state.noteSeq, sent.state.seq], ['Not done: at frame edge: the picture cannot move left any further', 1, 1]);
  // the next request clears what was said about the last one, and a move that made room says so
  r.setAnswer(withRemote({ seq: 2, move: { type: 'bop', direction: 'left-right', bpm: 120, durationMs: 4000, prepare: true }, moveSeq: 2 }));
  await r.tick(); await r.tick();
  assert.deepEqual(r.cam.get().note, { seq: 2, text: 'Moved in to 1.5x first, to have room for the bop.' });
});

test('a dolly counts whoever is holding the phone in, tells them to walk, and clears the line when it ends', async () => {
  const seen = [];
  const r = rig({ rules: { ...rules, remoteSteps, reportOf, dollyCue }, move: async (m, cue, s) => { cue('count', 3); seen.push(r.cam.get().cue); cue('go', 0); seen.push(r.cam.get().cue); s.shot = { zoom: 1.5 }; return { ok: true, zoom: 1.5, refused: false }; } });
  await r.cam.join('ABC234');
  r.setAnswer(withRemote({ seq: 1, move: { type: 'dolly', direction: 'in', durationMs: 5000, leadMs: 3000 }, moveSeq: 1 }));
  await r.tick(); await r.tick();
  assert.deepEqual(seen, ['Dolly in 3. Get ready to walk away from the artist.', 'Walk away from the artist now, steadily, for 5 s.']);
  assert.equal(r.cam.get().cue, null);
  assert.equal(r.cam.get().zoom, 1.5);
  assert.equal(r.cam.get().note, null, 'nothing to say about a move that went as asked');
});

test('30 or 60 frames a second: chosen on the phone or from the controller, restarting the camera, and refused on a lens without it', async () => {
  const r = remoteRig();
  await r.cam.join('ABC234');
  assert.deepEqual([r.cam.get().fps, r.cam.get().rates], [30, { choices: [30, 60], floats: false }]);
  assert.equal(await r.cam.setFps(60), true);
  assert.equal(r.cam.get().fps, 60);
  assert.equal(r.cam.session().o.frameRate, 60, 'the camera is reopened at the new rate');
  assert.equal(r.cam.session().o.steadyRate, true);
  assert.equal(r.openCount(), 1, 'one camera open, not two');
  // From the controller: applied once, at the check-in.
  r.setAnswer(withRemote({ seq: 1, fps: 30, fpsSeq: 1 }));
  await r.tick();
  assert.equal(r.cam.get().fps, 30);
  assert.equal(r.cam.session().o.frameRate, 30);
  // A lens with no 60: refused, said, and the camera is left running as it was.
  const plain = remoteRig({ rates: [30] });
  await plain.cam.join('ABC234');
  const opens = plain.log.filter((l) => l[0] === 'open').length;
  assert.equal(await plain.cam.setFps(60), false);
  plain.setAnswer(withRemote({ seq: 1, fps: 60, fpsSeq: 1 }));
  await plain.tick();
  assert.equal(plain.cam.get().fps, 30);
  assert.equal(plain.log.filter((l) => l[0] === 'open').length, opens, 'the camera was not restarted for a rate it cannot run');
  assert.deepEqual(plain.cam.get().note, { seq: 1, text: 'Not done: this lens cannot hold 60 frames a second.' });
});
