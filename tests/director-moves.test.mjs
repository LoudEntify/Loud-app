// tests/director-moves.test.mjs — the director's moves inside a shot, the
// moves as requests to a camera, and cuts that land on time.
//
// Korey, 8 Dec 2026: "Can you fix all the limits stated above ... we have
// tested all these functions before. So we just need to test them within
// the ambits of a full flow."
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { directorMove, homeMove, MOVE_CHANCE, PUSH_IN } from '../lib/director/moves.js';
import { steady } from '../lib/director/autoCut.js';
import { cleanMove, mergeRemote, cleanRemote, remoteSteps, controlView } from '../lib/cameraRemote.js';
import { DEFAULT_DIRECTION } from '../lib/direction.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const settings = (t = {}) => ({ ...DEFAULT_DIRECTION, techniques: { ...DEFAULT_DIRECTION.techniques, ...t } });
const PHONE = { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 } };
// A cut number on which this show's director does make a move, found the way the rule finds it.
const moving = (seed) => { for (let n = 1; n < 200; n += 1) if (steady(`${seed}:move`, n) < MOVE_CHANCE && !(n >= 2 && steady(`${seed}:move`, n - 2) < MOVE_CHANCE)) return n; throw new Error('none'); };

test('a move is one of the three the device tests proved, cleaned of anything else', () => {
  assert.deepEqual(cleanMove({ type: 'zoom', to: 1.26, durationMs: 4000, junk: 1 }), { type: 'zoom', to: 1.3, durationMs: 4000 });
  assert.deepEqual(cleanMove({ type: 'pan', direction: 'left' }), { type: 'pan', direction: 'left', durationMs: 3000 });
  assert.deepEqual(cleanMove({ type: 'bop', direction: 'left-right', bpm: 999, durationMs: 50 }), { type: 'bop', direction: 'left-right', bpm: 200, durationMs: 200 }, 'held inside what a bop can be');
  for (const bad of [null, {}, { type: 'dolly' }, { type: 'zoom' }, { type: 'zoom', to: 99 }, { type: 'pan', direction: 'around' }, { type: 'bop', direction: 'sideways' }]) assert.equal(cleanMove(bad), null);
});

test('a move is performed once: marked with the request that asked for it, and left behind by the next request', () => {
  const a = mergeRemote({ seq: 2, zoom: 1.5 }, { move: { type: 'pan', direction: 'left' } }).remote;
  assert.equal(a.seq, 3); assert.equal(a.moveSeq, 3); assert.equal(a.zoom, 1.5, 'the setting asked earlier is kept');
  assert.deepEqual(remoteSteps(a, 2, { ...PHONE, zoom: 1.5 }).steps, [{ do: 'move', move: { type: 'pan', direction: 'left', durationMs: 3000 } }]);
  const b = mergeRemote(a, { flip: true }).remote;
  assert.equal(b.seq, 4); assert.equal(b.moveSeq, 3);
  assert.deepEqual(remoteSteps(b, 3, { ...PHONE, zoom: 1.5 }).steps.map((x) => x.do), ['lens', 'zoom'], 'the mirror is set (and the zoom put back after the camera restarts); the pan is not performed again');
  assert.equal(cleanRemote({ seq: 4, move: { type: 'pan', direction: 'left' } }).move, undefined, 'a move with no mark is not a move');
});

test('a move starts from where the camera is: it does not first snap the zoom to an older setting', () => {
  const r = mergeRemote({ seq: 1, zoom: 2 }, { move: { type: 'zoom', to: 2.5, durationMs: 4000 } }).remote;
  const steps = remoteSteps(r, 1, { ...PHONE, zoom: 1.2 }).steps;   // the person holding the phone had pulled it back
  assert.deepEqual(steps, [{ do: 'move', move: { type: 'zoom', to: 2.5, durationMs: 4000 } }]);
  assert.equal(controlView({ device: { ...PHONE, zoom: 1.2, seq: 1 }, remote: r }).zoom, 1.2, 'and the board shows the phone\'s own zoom while the move is in flight');
});

test('the director moves a camera only if it can, only with moves the artist left on, and not on every shot', () => {
  const n = moving('show-1');
  assert.equal(directorMove({ settings: settings(), seed: 'show-1', cutSeq: n, device: null }), null, 'a camera that reports nothing (a webcam, an older app) is left alone');
  assert.equal(directorMove({ settings: settings({ zoom: false, pan: false, bop: false }), seed: 'show-1', cutSeq: n, device: PHONE }), null);
  const only = (t) => directorMove({ settings: settings({ zoom: false, pan: false, bop: false, ...t }), seed: 'show-1', cutSeq: n, device: PHONE, holdMs: 6000 });
  assert.deepEqual(only({ zoom: true }), { move: { type: 'zoom', to: 1.3, durationMs: 4800 }, home: 1 }, `a push in to ${PUSH_IN} of where it started, over most of the shot`);
  // 13 Dec: a pan and a bop need 1.5x to have room to move in. At 1x the phone refuses them, so the director does not choose them there.
  assert.equal(only({ pan: true }), null, 'no pan on a camera at 1x: it would sit still');
  assert.equal(only({ bop: true }), null, 'no bop on a camera at 1x either');
  const tight = (t) => directorMove({ settings: settings({ zoom: false, pan: false, bop: false, ...t }), seed: 'show-1', cutSeq: n, device: { ...PHONE, zoom: 1.5 }, holdMs: 6000 });
  assert.equal(tight({ pan: true }).move.type, 'pan'); assert.ok(['left', 'right'].includes(tight({ pan: true }).move.direction));
  assert.deepEqual(tight({ bop: true }).move, { type: 'bop', direction: 'left-right', bpm: 120, durationMs: 4800 });
  assert.equal(tight({ pan: true }).move.prepare, undefined, 'the director never moves a camera in by itself to make room');
  assert.equal(directorMove({ settings: settings({ pan: false, bop: false }), seed: 'show-1', cutSeq: n, device: { ...PHONE, zoom: 5 } }), null, 'already at the lens\'s most: nothing to push into');
  const made = Array.from({ length: 200 }, (_, i) => directorMove({ settings: settings(), seed: 'show-1', cutSeq: i + 1, device: PHONE })).map(Boolean);
  const share = made.filter(Boolean).length / made.length;
  assert.ok(share > 0.1 && share < 0.45, `about a quarter to four in ten shots, got ${share}`);
  assert.ok(made.every((m, i) => !(m && made[i - 2])), 'never on two visits to a camera running');
  assert.deepEqual(directorMove({ settings: settings(), seed: 'show-1', cutSeq: n, device: PHONE }), directorMove({ settings: settings(), seed: 'show-1', cutSeq: n, device: PHONE }), 'every server reaches the same answer');
});

test('a camera that was pushed in is put back while it is off air', () => {
  assert.deepEqual(homeMove({ seq: 3, home: 1 }), { move: { type: 'zoom', to: 1, durationMs: 300 }, home: null });
  assert.equal(homeMove({ seq: 3 }), null); assert.equal(homeMove(null), null);
  const pushed = mergeRemote({ seq: 1 }, { move: { type: 'zoom', to: 1.3, durationMs: 4800 }, home: 1 }).remote;
  assert.equal(pushed.home, 1);
  const back = mergeRemote(pushed, homeMove(pushed)).remote;
  assert.equal(back.home, undefined, 'and then it has nowhere left to go back to');
  assert.deepEqual(back.move, { type: 'zoom', to: 1, durationMs: 300 });
});

test('the heartbeat: the director\'s cut, its move, and when the next cut is due', () => {
  const tick = read('app/api/artist/shows/[id]/tick/route.js');
  assert.match(tick, /show\.performance_mode !== 'versus' && directing\(program\) === 'auto'/);
  assert.match(read('lib/director/inputs.js'), /DIRECTOR_INPUTS_MS = 6000/, 'the direction and the cameras are kept a few seconds, not read on every heartbeat');
  assert.match(tick, /import \{ directorInputs, cutsPresent \} from/);
  assert.match(tick, /dueInMs: decision\.holdMs == null \? null : Math\.max\(0, \(program\.at \|\| startedMs\) \+ decision\.holdMs - Date\.now\(\)\)/, 'a length of time, not a clock time: the screen\'s clock may be wrong');
  assert.match(tick, /directCamera\(admin, \{[^}]*\}\)\.catch\(\(\) => \{\}\);/, 'the move is not waited for and cannot fail the heartbeat');
  assert.match(tick, /live: Boolean\([^)]*\), program, director,/);
  const board = read('components/artist/StudioBoard.jsx');
  assert.match(board, /setTimeout\(\(\) => \{ duePlanned\.current = null; askedFor\.current = shot; beatRef\.current\?\.\(\); \}, dueInMs \+ 40\)/, 'the board sends one heartbeat when the cut is due');
  assert.match(board, /askedFor\.current === shot\) return undefined;/, 'and only one per shot, so a cut that is not made is never asked for in a loop');
});

test('a request to a camera is followed by a tap on the shoulder, and the phone listens for it', () => {
  const pair = read('app/api/camfeed/pair/route.js');
  const at = pair.indexOf("if (action === 'control')"); const block = pair.slice(at, pair.indexOf("if (action === 'migrate')", at));
  assert.ok(block.indexOf('.update({ remote: merged.remote })') < block.indexOf('nudgeCamera({'), 'stored first, then nudged');
  const nudge = read('lib/cameraNudge.js');
  assert.match(nudge, /updateParticipant\(room, identity, JSON\.stringify\(/);
  assert.match(nudge, /Promise\.race\(/, 'never waits long for the camera service');
  assert.match(read('native/src/cameraSession.js'), /RoomEvent\.ParticipantMetadataChanged[\s\S]{0,260}this\.onEvent\('nudge', null\)/);
  assert.match(read('native/src/pairedCameraController.js'), /else if \(kind === 'nudge'\) poll\(\);/);
  assert.match(read('native/src/cameraSession.js'), /async move\(m, onPhase = \(\) => \{\}\) \{[\s\S]*bopPlan\(\{[\s\S]*panPlan\(\{[\s\S]*LoudCamera\.move\(m\.type, plan\.mode, plan\.steps/, 'pan and bop are the spike\'s proven plans and native call');
});
