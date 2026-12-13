// The techniques on the controller (lib/techniques.js), Korey 13 Dec 2026:
// "On the controller's shares all the techniques e.g. bop, dolly effects
// and all other effects we simulated and agreed have not been
// implemented. Implement them."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SHOT_SIZES, shotSizes, zoomTargets, techniqueMove, techniqueLine, dollyRange, dollyCue,
  PAN_SIZES, PAN_WAYS, BOP_PRESETS, BOP_WAYS, DOLLY_WAYS, TECHNIQUE_TABS, TECHNIQUE_DEFAULTS, ROOM_TO_MOVE_ZOOM, DOLLY_LEAD_MS,
  ZOOM_LENGTHS_MS, PAN_LENGTHS_MS, BOP_LENGTHS_MS, DOLLY_LENGTHS_MS,
} from '../lib/techniques.js';
import { cleanMove, cleanRemoteChange, mergeRemote, cleanDeviceState, controlView, remoteSteps, reportOf, MOVE_TYPES, MOVE_MS, REMOTE_VERSION } from '../lib/cameraRemote.js';
import { MIN_PAN_ZOOM, BOP_DIRECTIONS, EASINGS, panPlan, bopPlan, capsFor } from '../lib/camera/zoomPlan.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const LENS = { min: 1, max: 5 };
const at = (zoom, limits = LENS) => ({ limits, zoom });

test('every technique that was agreed is on the list, with the options it was agreed with', () => {
  assert.deepEqual(TECHNIQUE_TABS.map((t) => t.key), ['zoom', 'pan', 'bop', 'dolly']);
  // 12 Oct: the in-shots, made with the lens
  assert.deepEqual(SHOT_SIZES.map((s) => s.label), ['Wide', 'Medium close-up', 'Close-up', 'Extreme close-up']);
  // 12 Oct: panning up, down, left and right
  assert.deepEqual(PAN_WAYS.map((w) => w.key).sort(), ['down', 'left', 'right', 'up']);
  // 21 Oct: presets for the bop, a direction, and how long it runs
  assert.deepEqual(BOP_PRESETS.map((p) => p.key), ['soft', 'standard', 'hard']);
  assert.equal(BOP_PRESETS.find((p) => p.key === 'standard').strength, 1, 'Standard is the bounce as it was tested on the device');
  assert.deepEqual(BOP_WAYS.map((w) => w.key).sort(), [...BOP_DIRECTIONS].sort(), 'every direction the phone can bop in');
  // 21 Oct: the dolly in both directions
  assert.deepEqual(DOLLY_WAYS.map((w) => w.key), ['in', 'out']);
  // one number, two files: the phone refuses a pan below this, and the board knows it
  assert.equal(ROOM_TO_MOVE_ZOOM, MIN_PAN_ZOOM);
  // every length on offer is one the server will carry
  for (const ms of [...ZOOM_LENGTHS_MS, ...PAN_LENGTHS_MS, ...BOP_LENGTHS_MS, ...DOLLY_LENGTHS_MS]) assert.ok(ms >= MOVE_MS.min && ms <= MOVE_MS.max, String(ms));
  for (const k of Object.keys(TECHNIQUE_DEFAULTS)) assert.ok(TECHNIQUE_TABS.some((t) => t.key === k));
});

test('shot sizes: set with the lens, and a size the lens cannot reach is marked, never made looser', () => {
  const five = shotSizes(LENS, 1);
  assert.deepEqual(five.map((s) => [s.key, s.zoom, s.reachable, s.on]), [['wide', 1, true, true], ['medium', 1.5, true, false], ['close', 2, true, false], ['extreme', 3, true, false]]);
  assert.equal(shotSizes(LENS, 2).find((s) => s.on).key, 'close');
  const two = shotSizes({ min: 1, max: 2 }, 1);
  assert.equal(two.find((s) => s.key === 'extreme').reachable, false, 'an extreme close-up at 2x is not one');
  assert.equal(two.find((s) => s.key === 'close').reachable, true);
  assert.deepEqual(shotSizes(null).map((s) => s.reachable), [true, false, false, false], 'no report of a range: only Wide');
});

test('zoom: a push in or a pull out, to a chosen zoom inside the lens, over a chosen time', () => {
  const steps = zoomTargets(LENS, 1.5);
  assert.deepEqual(steps.map((t) => t.zoom), [1, 1.2, 1.5, 2, 2.5, 3, 4, 5]);
  assert.deepEqual(steps.filter((t) => t.way === 'out').map((t) => t.zoom), [1, 1.2]);
  assert.equal(steps.find((t) => t.zoom === 1.5).way, 'here');
  assert.deepEqual(zoomTargets({ min: 1, max: 2.6 }, 1).map((t) => t.zoom), [1, 1.2, 1.5, 2, 2.5, 2.6], 'the lens\'s own most is always on offer');
  assert.deepEqual(techniqueMove('zoom', { to: 2, durationMs: 6000 }, at(1)), { move: { type: 'zoom', to: 2, durationMs: 6000, easing: 'ease-in-out' }, why: null });
  assert.equal(techniqueMove('zoom', { to: 9 }, at(1)).move.to, 5, 'held inside the lens');
  assert.match(techniqueMove('zoom', { to: 2 }, at(2)).why, /already there/);
  assert.match(techniqueMove('zoom', { to: 2 }, at(1, { min: 1, max: 1 })).why, /no zoom/);
  assert.match(techniqueMove('zoom', {}, at(1)).why, /how far/);
  assert.match(techniqueLine('zoom', { to: 2, durationMs: 6000 }, at(1)), /^Push in from 1\.0x to 2\.0x over 6 s\.$/);
  assert.match(techniqueLine('zoom', { to: 1, durationMs: 2000 }, at(2)), /^Pull out from 2\.0x to 1\.0x over 2 s\.$/);
});

test('pan and bop: every option reaches the phone, and a wide camera moves in first so the press is never wasted', () => {
  assert.deepEqual(techniqueMove('pan', { direction: 'up', size: 'large', durationMs: 5000 }, at(2)).move, { type: 'pan', direction: 'up', degree: 0.2, durationMs: 5000, prepare: true });
  assert.deepEqual(techniqueMove('pan', {}, at(2)).move, { type: 'pan', direction: 'left', degree: PAN_SIZES[1].degree, durationMs: 3000, prepare: true });
  assert.deepEqual(techniqueMove('bop', { preset: 'hard', direction: 'up-down', bpm: 96, durationMs: 8000 }, at(2)).move, { type: 'bop', direction: 'up-down', bpm: 96, strength: 1.5, durationMs: 8000, prepare: true });
  assert.equal(techniqueMove('bop', { bpm: 900 }, at(2)).move.bpm, 200);
  assert.match(techniqueLine('pan', {}, at(1)), /moves in to 1\.5x first/);
  assert.doesNotMatch(techniqueLine('pan', {}, at(2)), /first/);
  assert.match(techniqueLine('bop', { preset: 'soft', bpm: 100 }, at(2)), /^Soft bop at 100 beats a minute for 4 s\.$/);
  // a lens that cannot reach 1.5x: said before the press, not after
  assert.match(techniqueMove('pan', {}, at(1, { min: 1, max: 1.2 })).why, /needs 1\.5x, and this lens stops at 1\.2x/);
  assert.equal(techniqueMove('bop', {}, at(1, { min: 1, max: 1.2 })).move, null);
});

test('the dolly: both directions, between the wide framing and 1.5x of it, with a count for whoever holds the phone', () => {
  assert.deepEqual(dollyRange(LENS), { ok: true, wide: 1, tight: 1.5 });
  assert.deepEqual(dollyRange({ min: 1, max: 1.3 }), { ok: true, wide: 1, tight: 1.3 }, 'a shorter lens does a shorter dolly');
  assert.equal(dollyRange({ min: 1, max: 1.1 }).ok, false);
  assert.equal(dollyRange({ min: 1, max: 1 }).ok, false);
  assert.deepEqual(techniqueMove('dolly', { direction: 'out', durationMs: 8000 }, at(1)).move, { type: 'dolly', direction: 'out', durationMs: 8000, leadMs: DOLLY_LEAD_MS });
  assert.match(techniqueMove('dolly', {}, at(1, { min: 1, max: 1 })).why, /too little zoom/);
  assert.match(techniqueLine('dolly', { direction: 'in', durationMs: 5000 }, at(1)), /counts down from 3, then the lens goes 1\.0x to 1\.5x over 5 s while whoever holds it walks away from the artist\./);
  assert.match(techniqueLine('dolly', { direction: 'out' }, at(1)), /1\.5x to 1\.0x .* walks towards the artist/);
  const move = { type: 'dolly', direction: 'out', durationMs: 5000 };
  assert.equal(dollyCue(move, 'count', 3), 'Dolly in 3. Get ready to walk towards the artist.');
  assert.equal(dollyCue(move, 'go'), 'Walk towards the artist now, steadily, for 5 s.');
  assert.equal(dollyCue(move, 'done'), null);
  assert.equal(dollyCue({ type: 'pan' }, 'go'), null);
});

test('the server carries each option and nothing else, as if a stranger wrote the request', () => {
  assert.deepEqual([...MOVE_TYPES], ['zoom', 'pan', 'bop', 'dolly']);
  // every move the board can build survives the server's check unchanged
  for (const [kind, o, where] of [['zoom', { to: 2 }, at(1)], ['pan', { direction: 'down', size: 'small' }, at(2)], ['bop', { preset: 'soft', direction: 'up', bpm: 140 }, at(2)], ['dolly', { direction: 'out' }, at(1)]]) {
    const { move } = techniqueMove(kind, o, where);
    assert.deepEqual(cleanMove(move), move, kind);
  }
  assert.deepEqual(cleanMove({ type: 'pan', direction: 'up', degree: 9, durationMs: 3000, prepare: 'yes', extra: 1 }), { type: 'pan', direction: 'up', degree: 0.3, durationMs: 3000 });
  assert.deepEqual(cleanMove({ type: 'bop', direction: 'left', strength: 50 }), { type: 'bop', direction: 'left', bpm: 120, durationMs: 4000, strength: 2 });
  assert.deepEqual(cleanMove({ type: 'zoom', to: 2, easing: 'bounce' }), { type: 'zoom', to: 2, durationMs: 4000 }, 'an easing nobody knows is left out');
  for (const e of ['linear', 'ease-in-out', 'ease-out']) assert.ok(EASINGS.includes(e) && cleanMove({ type: 'zoom', to: 2, easing: e }).easing === e);
  assert.deepEqual(cleanMove({ type: 'dolly', direction: 'in', durationMs: 999999, leadMs: 60000 }), { type: 'dolly', direction: 'in', durationMs: 15000, leadMs: 5000 });
  assert.equal(cleanMove({ type: 'dolly', direction: 'sideways' }), null);
  assert.equal(cleanMove({ type: 'vertigo' }), null);
  // the director's moves, which carry no options, are what they were
  assert.deepEqual(cleanMove({ type: 'pan', direction: 'left', durationMs: 4800 }), { type: 'pan', direction: 'left', durationMs: 4800 });
  // stored, marked as a move, and handed to the phone once
  const { remote } = mergeRemote({ seq: 4, zoom: 2 }, { move: { type: 'dolly', direction: 'in', durationMs: 5000 } });
  assert.equal(remote.moveSeq, 5);
  assert.deepEqual(remoteSteps(remote, 4, { zoom: 2, facing: 'back', limits: LENS }).steps, [{ do: 'move', move: { type: 'dolly', direction: 'in', durationMs: 5000, leadMs: 3000 } }]);
  assert.equal(cleanRemoteChange({ move: { type: 'dolly' } }), null);
});

test('the phone says what it could not do, the board shows it for that request only, and an older app is told apart', () => {
  const phone = { zoom: 1, facing: 'back', flip: false, turned: false, limits: LENS };
  const report = reportOf({ ...phone, note: { seq: 7, text: 'Not done: no room for a bop at this framing' } }, 7);
  assert.equal(report.v, REMOTE_VERSION);
  assert.deepEqual([report.note, report.noteSeq], ['Not done: no room for a bop at this framing', 7]);
  assert.equal(reportOf(phone, 7).note, undefined);
  // cleaned as a stranger's text: no markup, one line, short
  const dirty = cleanDeviceState({ zoom: 1, note: `<b>hi</b>\n${'x'.repeat(400)}`, noteSeq: 2 });
  assert.ok(dirty.note.length <= 160 && !/[<>\n]/.test(dirty.note));
  assert.equal(cleanDeviceState({ zoom: 1, note: 'no seq' }).note, undefined, 'a note that belongs to no request is dropped');
  const view = controlView({ device: report, remote: { seq: 7, move: { type: 'bop', direction: 'left' }, moveSeq: 7 } });
  assert.equal(view.note, 'Not done: no room for a bop at this framing');
  assert.equal(view.techniques, true);
  assert.equal(controlView({ device: report, remote: { seq: 8, zoom: 2 } }).note, null, 'a later request does not wear the old note');
  assert.equal(controlView({ device: { ...phone, seq: 3 }, remote: null }).techniques, false, 'an app from before this is not offered what it would ignore');
});

test('the phone: options reach the proven plans, a wide camera makes room first, and a dolly is an even zoom after a count', () => {
  const session = read('native/src/cameraSession.js');
  assert.match(session, /bopPlan\(\{ direction: m\.direction, bpm: m\.bpm, durationMs: m\.durationMs, strength: m\.strength, shot: this\.shot, caps, stepMs \}\)/);
  assert.match(session, /panPlan\(\{ direction: m\.direction, degree: m\.degree, durationMs: m\.durationMs, shot: this\.shot, caps, stepMs \}\)/);
  assert.match(session, /if \(m\?\.prepare && this\.shot\.zoom < MIN_PAN_ZOOM - 1e-6\)/);
  assert.match(session, /await this\.setZoom\(MIN_PAN_ZOOM, 500\)/);
  assert.match(session, /if \(m\?\.type === 'dolly'\) return this\.dolly\(m, onPhase\);/);
  const dolly = session.slice(session.indexOf('async dolly('));
  assert.match(dolly, /dollyRange\(this\.zoomLimits\(\)\)/);
  assert.match(dolly, /m\.direction === 'out' \? \[range\.tight, range\.wide\] : \[range\.wide, range\.tight\]/);
  assert.match(dolly, /onPhase\('count', n\)[\s\S]*onPhase\('go', 0\)[\s\S]*this\.setZoom\(to, m\.durationMs, 'linear'\)/, 'an even speed, so it matches a steady walk');
  // the plans take the options: a missing one falls back to the tested default
  const caps = capsFor({ zoomRange: { min: 1, max: 5 }, activeArray: { width: 4000, height: 3000 } }, { deviceZoomMin: 1, deviceZoomMax: 5, frameSource: 'gpu' });
  const shot = { zoom: 2, cx: 0.5, cy: 0.5 };
  const small = panPlan({ direction: 'left', degree: 0.08, shot, caps }); const big = panPlan({ direction: 'left', degree: 0.2, shot, caps });
  if (!small.refused && !big.refused) assert.ok(big.travelRequested > small.travelRequested, 'How far changes how far');
  assert.equal(panPlan({ direction: 'left', degree: undefined, shot, caps }).travelRequested, panPlan({ direction: 'left', shot, caps }).travelRequested);
  const soft = bopPlan({ direction: 'left-right', strength: 0.6, shot, caps }); const hard = bopPlan({ direction: 'left-right', strength: 1.5, shot, caps });
  assert.ok(hard.amplitudeRequested > soft.amplitudeRequested, 'Feel changes how hard it hits');
  // the screen of the phone that is the camera shows the count and what it could not do
  const screen = read('native/app/camera.js');
  assert.match(screen, /testID="camera-cue"/); assert.match(screen, /testID="camera-note"/);
  assert.match(read('native/src/pairedCamera.js'), /dollyCue/);
});

test('the board: a Techniques section on the camera that is lined up, with every option and what the camera said', () => {
  const board = read('components/artist/StudioBoard.jsx');
  assert.match(board, /<Section id="techniques">/);
  assert.match(board, /\{directionSection\}\{techniquesSection\}\{colourSection\}/, 'after Direction, before Colour');
  assert.match(board, /previewIsPhone \? phoneCameras\.find\(\(r\) => cutOfRow\(r\) === previewRole\) : null/, 'it follows the camera in the preview');
  assert.match(board, /data-testid="tech-empty"/, 'and says what is needed when no phone is paired');
  const panel = read('components/artist/board/Techniques.jsx');
  for (const id of ['tech-size-', 'tech-tab-', 'tech-zoom-to-', 'tech-zoom-over-', 'tech-pan-', 'tech-pan-size-', 'tech-pan-over-', 'tech-bop-', 'tech-bop-way-', 'tech-bop-bpm', 'tech-bop-for-', 'tech-dolly-', 'tech-dolly-over-', 'tech-do', 'tech-line', 'tech-status']) assert.ok(panel.includes(id), id);
  assert.match(panel, /useCameraRemote\(\{ pairing, accessToken, onChanged, onError \}\)/, 'asked the same way as every other camera control');
  assert.match(panel, /view\.note \? `The camera says: \$\{view\.note\}`/);
  assert.match(panel, /disabled=\{busy \|\| !move \|\| !view\.techniques\}/);
  const remote = read('components/artist/board/CameraRemote.jsx');
  assert.match(remote, /action: 'control', id: pairing\.id, change/);
  assert.doesNotMatch(remote, /remote-bop-/, 'the five buttons with no options are gone: the moves are in one place');
});

test('a move does not hold up the check-in, and reports when it ends', () => {
  const controller = read('native/src/pairedCameraController.js');
  assert.match(controller, /else if \(s\.do === 'move'\) move\(s\.move, seq\)\.then\(\(\) => \{ if \(mine === run\) poll\(\); \}, \(\) => \{\}\);/);
  assert.match(controller, /const said = r\?\.refused \? `Not done: \$\{r\.reason \|\| 'the camera could not do that'\}` : \(r\?\.reason \|\| null\);/);
});
