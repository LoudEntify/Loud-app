// tests/kit-steps.test.mjs
// ─────────────────────────────────────────────────────────────
// Kit check as six steps, one per screen.
//
// Korey, 1 Dec: "kit check should follow a sequence and each step has
// its own screen. Once the step is complete it shows a green okay mark,
// and a next or previous button." And of the cameras: "we do not need
// to be seeing a list of unadded cameras."
//
// The decisions are in lib/kitSteps.js and are tested here by calling
// them. The last tests read the screens, for the few things that are
// only true of how they are wired.
// ─────────────────────────────────────────────────────────────

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  KIT_STEPS, STEP_COUNT, stepIndex, stepAt, nextStep, previousStep, isFirstStep, isLastStep,
  stepLabel, progressSegments, markOfCheck, cameraStepState, camerasStepState, micStepState,
  trackStepState, phoneStepState, kitStepStates, summaryRows, goLiveVerdict, goLiveLine,
  clockLabel, zoomStepFor, nextZoom, zoomLabel, sendingTiles,
} from '../lib/kitSteps.js';
import { flipOverrideFor, viewersSeeLine, mirrorRule } from '../lib/camera/facing.js';
import { describeMonitor, ROUTINE_STOPS } from '../lib/audio/monitor.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** A source file with its comments removed, so a test reads code and not prose about code. */
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

const ALL_GOOD = {
  mic_signal: { status: 'ready', detail: 'Good level' },
  connection: { status: 'ready', detail: 'Strong enough to stream' },
  charging: { status: 'ready', detail: 'Plugged in' },
  dnd: { status: 'ready', detail: 'On (confirmed by you)' },
};

test('six steps, in the order agreed, and only the camera steps keep the picture sharp', () => {
  assert.equal(STEP_COUNT, 6);
  assert.deepEqual(KIT_STEPS.map((s) => s.key), ['camera', 'cameras', 'mic', 'track', 'phone', 'ready']);
  assert.deepEqual(KIT_STEPS.filter((s) => s.sharp).map((s) => s.key), ['camera', 'cameras']);
  assert.equal(stepLabel('mic'), 'Step 3 of 6');
});

test('Next and Previous walk the steps and stop at the ends', () => {
  let at = 'camera';
  const walked = [at];
  for (let i = 0; i < 10; i += 1) { at = nextStep(at); walked.push(at); }
  assert.deepEqual(walked.slice(0, 6), ['camera', 'cameras', 'mic', 'track', 'phone', 'ready']);
  assert.equal(at, 'ready', 'Next on the last step stays on it');
  assert.equal(previousStep('camera'), 'camera', 'Previous on the first step stays on it');
  assert.equal(previousStep('ready'), 'phone');
  assert.equal(isFirstStep('camera'), true);
  assert.equal(isLastStep('ready'), true);
  assert.equal(isLastStep('phone'), false);
  // Anything that is not a step is the first one, never a crash.
  assert.equal(stepIndex('nonsense'), 0);
  assert.equal(stepAt(99).key, 'ready');
  assert.equal(stepAt(-3).key, 'camera');
  assert.equal(stepAt(NaN).key, 'camera');
});

test('the bar shows where the artist is, one segment per step', () => {
  assert.deepEqual(progressSegments('camera'), ['here', 'ahead', 'ahead', 'ahead', 'ahead', 'ahead']);
  assert.deepEqual(progressSegments('track'), ['done', 'done', 'done', 'here', 'ahead', 'ahead']);
  assert.deepEqual(progressSegments('ready'), ['done', 'done', 'done', 'done', 'done', 'here']);
});

test('a finished step earns the green tick; an unfinished measurement is not a failure', () => {
  assert.equal(markOfCheck({ status: 'ready' }), 'ok');
  assert.equal(markOfCheck({ status: 'checking' }), 'checking');
  assert.equal(markOfCheck({ status: 'fix' }), 'warn');
  assert.equal(markOfCheck({ status: 'skipped' }), 'warn');
  assert.equal(markOfCheck(undefined), 'checking');
});

test('camera step: a picture is ok, no permission is the one stop', () => {
  assert.deepEqual(cameraStepState({ picture: 'live' }), { mark: 'ok', line: 'Picture looks good' });
  assert.equal(cameraStepState({ picture: 'starting' }).mark, 'checking');
  assert.equal(cameraStepState({ picture: 'blocked' }).mark, 'stop');
  assert.match(cameraStepState({ picture: 'blocked' }).line, /Allow camera access/);
  const failed = cameraStepState({ picture: 'failed', error: 'The room would not open.' });
  assert.equal(failed.mark, 'warn');
  assert.equal(failed.line, 'The room would not open.');
});

test('cameras step: one is enough, and it says so', () => {
  assert.deepEqual(camerasStepState({ ready: 1 }), { mark: 'ok', line: '1 camera ready. One is enough.' });
  assert.deepEqual(camerasStepState({ ready: 3 }), { mark: 'ok', line: '3 cameras ready.' });
  assert.equal(camerasStepState({ ready: 0 }).mark, 'stop');
  assert.equal(camerasStepState({}).mark, 'stop');
});

test('track step: no track is fine; Bluetooth with no measurement is the warning', () => {
  assert.deepEqual(trackStepState({ hasTrack: false }), { mark: 'ok', line: 'No track for this show', needsSync: false });
  assert.deepEqual(trackStepState({ hasTrack: true, headphones: 'bluetooth', delayMs: 86 }), { mark: 'ok', line: 'In sync, 86 ms', needsSync: false });
  assert.equal(trackStepState({ hasTrack: true, headphones: 'wired', delayMs: 0 }).line, 'In sync, no delay');
  const bt = trackStepState({ hasTrack: true, headphones: 'bluetooth', delayMs: null });
  assert.equal(bt.mark, 'warn');
  assert.equal(bt.line, 'Not synced yet');
  assert.equal(bt.needsSync, true, 'which is what turns the Sync headphones button teal');
  assert.equal(trackStepState({ hasTrack: true, headphones: 'wired', delayMs: null }).mark, 'ok');
  assert.equal(trackStepState({ hasTrack: true, headphones: null, delayMs: null }).mark, 'warn');
});

test('phone step: the worst of its three rows, in words', () => {
  const good = phoneStepState({ checks: ALL_GOOD });
  assert.equal(good.mark, 'ok');
  assert.equal(good.line, 'Phone ready');
  assert.deepEqual(good.rows.map((r) => r.key), ['connection', 'charging', 'dnd']);

  const battery = phoneStepState({ checks: { ...ALL_GOOD, charging: { status: 'fix', detail: 'On battery, 64%. Plug in if you can.' } } });
  assert.equal(battery.mark, 'warn');
  assert.equal(battery.line, 'On battery, 64%. Plug in if you can.');

  const measuring = phoneStepState({ checks: { ...ALL_GOOD, connection: { status: 'checking', detail: 'Measuring' } } });
  assert.equal(measuring.mark, 'checking');
});

const states = (over = {}) => kitStepStates({
  picture: 'live', camerasReady: 2, checks: ALL_GOOD, hasTrack: true, headphones: 'wired', delayMs: 86, ...over,
});

test('the summary has one row per earlier step, each a way back to it', () => {
  const rows = summaryRows(states(), { camerasReady: 2 });
  assert.deepEqual(rows.map((r) => r.step), ['camera', 'cameras', 'mic', 'track', 'phone']);
  assert.ok(rows.every((r) => r.mark === 'ok'));
  assert.equal(rows[0].label, 'Camera');
  assert.equal(rows[1].label, '2 cameras');
  assert.equal(rows[3].label, 'Track and headphones: In sync, 86 ms');
  assert.equal(rows[4].label, 'Phone ready');

  const onBattery = states({ checks: { ...ALL_GOOD, charging: { status: 'fix', detail: 'On battery, 64%. Plug in if you can.' } } });
  const row = summaryRows(onBattery, { camerasReady: 2 })[4];
  assert.equal(row.mark, 'warn');
  assert.match(row.label, /^Phone: On battery/);
  assert.deepEqual(summaryRows(null), []);
});

test('the show must never stop: only a missing camera holds Go live back', () => {
  assert.deepEqual(goLiveVerdict(states()), { canGo: true, line: 'Everything is ready.' });

  // Warnings do not stop the show (docs/CLAUDE.md §4 rule 1).
  const warned = states({
    checks: { ...ALL_GOOD, charging: { status: 'fix', detail: 'On battery' }, mic_signal: { status: 'fix', detail: 'No signal' } },
    headphones: 'bluetooth', delayMs: null,
  });
  const v = goLiveVerdict(warned);
  assert.equal(v.canGo, true);
  assert.equal(v.line, '3 things to look at. You can still go on.');

  assert.equal(goLiveVerdict(states({ camerasReady: 0 })).canGo, false);
  assert.equal(goLiveVerdict(states({ picture: 'blocked' })).canGo, false);
  assert.equal(goLiveVerdict(null).canGo, false);
  // Still measuring is not a reason to wait.
  assert.equal(goLiveVerdict(states({ checks: { ...ALL_GOOD, connection: { status: 'checking' } } })).canGo, true);
});

test('the line under Go live says when the show is', () => {
  const at = new Date(2026, 11, 1, 20, 0).getTime();
  assert.equal(clockLabel(at), '8:00 pm');
  assert.equal(clockLabel(new Date(2026, 11, 1, 0, 5).getTime()), '12:05 am');
  assert.equal(clockLabel(new Date(2026, 11, 1, 12, 30).getTime()), '12:30 pm');
  assert.equal(clockLabel(NaN), '');
  assert.equal(goLiveLine({ show: { slated_at: new Date(at).toISOString() }, nowMs: at - 3_600_000 }), 'Your show starts at 8:00 pm.');
  assert.match(goLiveLine({ show: { slated_at: new Date(at).toISOString() }, nowMs: at + 1000 }), /slot has started/);
  assert.match(goLiveLine({ show: null }), /No show booked/);
  assert.match(goLiveLine({ show: undefined }), /Looking for your next show/);
  assert.match(goLiveLine({ show: {} }), /No start time/);
});

test('zoom buttons move in halves on a lens and in tenths on a crop, inside what the camera can do', () => {
  assert.equal(zoomStepFor(8), 0.5);
  assert.equal(zoomStepFor(1.2), 0.1);
  const lens = { min: 1, max: 3 };
  assert.equal(nextZoom(1, 1, lens), 1.5);
  assert.equal(nextZoom(2.9, 1, lens), 3, 'never past the top');
  assert.equal(nextZoom(1, -1, lens), 1, 'never below 1x');
  assert.equal(nextZoom(1.1, 1, { min: 1, max: 1.2 }), 1.2);
  assert.equal(nextZoom(1.2, 1, { min: 1, max: 1.2 }), 1.2);
  assert.equal(nextZoom(2, 1, null), 1, 'no limits means no zoom');
  assert.equal(zoomLabel(1), '1.0x');
  assert.equal(zoomLabel(2.5), '2.5x');
  assert.equal(zoomLabel(undefined), '1.0x');
});

test('the cameras step lists what is SENDING: this device, then the added cameras, and nothing unadded', () => {
  const cameras = [
    { identity: 'me', role: 'main' },
    { identity: 'camfeed-a-close-2222', role: 'close' },
    { identity: 'camfeed-a-side-3333', role: 'side' },
  ];
  const tiles = sendingTiles({ cameras, localIdentity: 'me' });
  assert.deepEqual(tiles.map((t) => [t.key, t.title, t.sub, t.cut]), [
    ['own', 'This phone', 'Main', 'main'],
    ['camfeed-a-close-2222', 'Camera 2', 'Close', 'close'],
    ['camfeed-a-side-3333', 'Camera 3', 'Side', 'side'],
  ]);
  assert.equal(tiles[0].own, true);

  // A pairing code nobody scanned is not in the room, so it cannot be
  // here: the function is never given pairings at all (the screen test
  // below checks the step is not either). That is the six "Main camera"
  // chips in Korey's screenshot, gone by construction.

  // This device before its publication has appeared: still listed.
  const early = sendingTiles({ cameras: [], localIdentity: null, ownLive: true, deviceWord: 'tablet' });
  assert.deepEqual(early.map((t) => [t.key, t.title]), [['own', 'This tablet']]);
  assert.equal(early[0].camera, null);

  // Nothing sending at all: no tiles, and the step says so.
  assert.deepEqual(sendingTiles({ cameras: [] }), []);
  assert.equal(camerasStepState({ ready: sendingTiles({ cameras: [] }).length }).mark, 'stop');

  // The same camera twice is one tile; rubbish is ignored.
  const twice = sendingTiles({ cameras: [cameras[1], cameras[1], null, {}, { identity: '' }], localIdentity: 'me' });
  assert.equal(twice.length, 1);
  // A role the director cannot cut to still shows, with no cut.
  // Only devices that were added as cameras. The same artist signed in
  // on another device is in the room too, and is not a camera: that was
  // the "one idle camera port" Korey saw before adding anything.
  const ghost = sendingTiles({ cameras: [{ identity: 'me', role: 'main' }, { identity: 'contestant-a-rehearsal-9f3c', role: 'main' }, { identity: 'x', role: 'director' }], localIdentity: 'me' });
  assert.deepEqual(ghost.map((t) => t.key), ['own']);
});

test('Flip means "the other way round from how it comes", on either lens', () => {
  assert.equal(flipOverrideFor('back', false), 'auto');
  assert.equal(flipOverrideFor('front', false), 'auto');
  assert.equal(flipOverrideFor('back', true), 'on');
  assert.equal(flipOverrideFor('front', true), 'off');
  // And the broadcast really does change sides.
  for (const facing of ['back', 'front']) {
    const plain = mirrorRule(facing, flipOverrideFor(facing, false)).flipBroadcast;
    const flipped = mirrorRule(facing, flipOverrideFor(facing, true)).flipBroadcast;
    assert.notEqual(plain, flipped, `${facing}: pressing Flip changes what viewers get`);
    assert.equal(viewersSeeLine(facing, false), 'Viewers see you the right way round.');
    assert.equal(viewersSeeLine(facing, true), 'Flipped: viewers see a mirror image.');
  }
});

test('coming back to a screen does not greet the artist with "the microphone was closed"', () => {
  // Korey's Kit Check screenshot, 1 Dec: "Hear yourself. Turned off: the
  // microphone was closed." Leaving the screen closed it; that is not news.
  assert.ok(ROUTINE_STOPS.includes('the microphone was closed'));
  assert.match(describeMonitor({ stoppedBecause: 'the microphone was closed' }).line, /^Hear your voice in your earphones/);
  // A reason they can act on is still said.
  assert.equal(describeMonitor({ stoppedBecause: 'your earphones were unplugged' }).line, 'Turned off: your earphones were unplugged.');
  // The native side must still be using these exact words, or the list above matches nothing.
  const kt = readFileSync(resolve(ROOT, 'native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudInputMeter.kt'), 'utf8');
  assert.match(kt, /"the microphone was closed"/);
});

// ── How the screens are wired ──────────────────────────────────

test('the screen is steps over the picture, with one owner for each thing there must be one of', () => {
  const route = code('native/app/artist/kit-check.js');
  // One rehearsal room, one meter provider, at the top; not one per step.
  assert.equal((route.match(/useRehearsalRoom\(/g) || []).length, 1);
  assert.equal((route.match(/<AudioMeterProvider/g) || []).length, 1);
  assert.match(route, /<KitCanvas[^>]*sharp=\{view === 'steps' && step\.sharp\}/, 'sharp only on the camera steps');
  assert.match(route, /kitStepStates\(/, 'marks come from lib/kitSteps.js');
  assert.ok(!/ScrollView/.test(route), 'no scrolling list of everything');
  for (const s of ['StepCamera', 'StepCameras', 'StepMic', 'StepTrack', 'StepPhone', 'StepReady']) {
    assert.match(route, new RegExp(`<${s}\\b`), `${s} is drawn`);
  }
  assert.match(route, /<KitFooter/);
  // The route does not hold the ten-times-a-second meter itself.
  assert.ok(!/useAudioMeter\(|useMeter\(/.test(route), 'the meter is read in a leaf, not in the route');

  const steps = code('native/src/kit/Steps.js');
  assert.match(steps, /testID="kit-add-camera"/, 'there is an Add camera button');
  assert.ok(!/describeRig|pairings/.test(steps), 'and the cameras step is never shown pairings');
  assert.match(code('native/src/kit/KitChrome.js'), /testID="kit-previous"[\s\S]*testID="kit-next"/);
});

test('this device is drawn from what it is SENDING, and the viewfinder never runs beside the capturer', () => {
  const canvas = code('native/src/kit/KitCanvas.js');
  // 'preview' (Expo's CameraView) is only reachable with no capturer or a failed room.
  const kind = canvas.slice(canvas.indexOf('export function ownPictureKind'), canvas.indexOf('export function OwnFeed'));
  assert.match(kind, /if \(rehearsal\?\.preview\?\.mediaStream\) return 'live';/, 'the picture shows as soon as the camera has one, before it is in the room');
  assert.match(kind, /if \(!capturer \|\| rehearsal\?\.phase === REHEARSAL_FAILED\) return 'preview';/);
  assert.match(kind, /return 'starting';\s*\}\s*$/, 'anything else waits for the capturer rather than opening a second camera');
  assert.match(canvas, /if \(RTCView && url\)/, 'nothing is drawn before the track has a stream to draw');
  assert.match(canvas, /camera\?\.publication\?\.track && camera\?\.participant/, 'and another camera is drawn only once its track has arrived');
  assert.match(canvas, /zOrder=\{overlay \? 1 : 0\}/, 'a small picture over the big one is told it is on top');
});

test('what was set in kit check is what the show opens with', () => {
  const own = code('native/src/ownCamera.js');
  assert.match(own, /await loadCameraPrefs\(\)/);
  assert.match(own, /flip: flipOverrideFor\(lens, Boolean\(prefs\?\.flip\)\)/);
  assert.match(own, /zoom: prefs\?\.zoom \?\? 1/);
  assert.match(own, /turned: Boolean\(prefs\?\.turned\)/);
  // The console asks for no particular lens, so the saved one is used.
  const console_ = code('native/app/artist/console/[id].js');
  const call = console_.slice(console_.indexOf('useOwnCamera({'), console_.indexOf('});', console_.indexOf('useOwnCamera({')));
  assert.ok(!/facing/.test(call));

  const session = code('native/src/cameraSession.js');
  assert.match(session, /LoudCamera\.move\('zoom', plan\.mode, plan\.steps, want\)/, 'zoom goes through the proven move');
  assert.match(session, /\(plan\.desiredRotation \+ \(this\.turned \? 180 : 0\)\) % 360/);
  // A zoom that will not apply never stops the camera.
  assert.match(session, /await this\.setZoom\(this\.startZoom\)\.catch\(/);
});

test('opening and closing the rehearsal camera take turns', () => {
  const room = code('native/src/rehearsalRoom.js');
  assert.match(room, /const inTurn = useCallback\(/);
  assert.match(room, /return inTurn\(async \(\) => \{ if \(s\) await s\.stop\(\)/, 'a close is queued');
  assert.match(room, /if \(mine !== run\.current\) \{ await cam\.stop\(\)\.catch\(\(\) => \{\}\); return; \}/, 'a superseded open closes what it opened');
});
