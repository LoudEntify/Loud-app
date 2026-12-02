// Korey, 2 Dec, points 2, 6 and 7 on a phone: cuts with no black frame,
// looks that show, transitions that run. The app's own video view
// (LoudVideoView) and the stage that stacks them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settleStage, phoneTransition, WAIT_FOR_FIRST_FRAME_MS } from '../lib/player/stageRules.js';
import { nativeLook, toBase64 } from '../lib/pipeline/lutNative.js';
import { builtInLook, sampleLut, LOOK_NAMES } from '../lib/pipeline/lut.js';
import { TRANSITION_KEYS } from '../lib/pipeline/transitions.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const all = () => true;
const T0 = 1_000_000;

test('a cut to a camera that is already drawing is made at once', () => {
  const shown = [{ identity: 'main', waitingFor: null, waitingSince: 0 }];
  const r = settleStage({ shown, asked: [{ identity: 'close' }], ready: all, present: all, now: T0 });
  assert.equal(r.shown[0].identity, 'close');
  assert.deepEqual(r.cuts, [{ place: 0, from: 'main', to: 'close' }]);
  assert.equal(r.waiting, false);
});

test('a cut to a camera with no picture yet holds what is on air', () => {
  const shown = [{ identity: 'main', waitingFor: null, waitingSince: 0 }];
  const notYet = (id) => id !== 'close';
  let r = settleStage({ shown, asked: [{ identity: 'close' }], ready: notYet, present: all, now: T0 });
  assert.equal(r.shown[0].identity, 'main', 'the camera on air stays on air');
  assert.equal(r.shown[0].waitingFor, 'close');
  assert.equal(r.waiting, true); assert.deepEqual(r.cuts, []);
  // Asked again a moment later, still no picture: nothing changes, and the wait is counted from the first ask.
  const again = settleStage({ shown: r.shown, asked: [{ identity: 'close' }], ready: notYet, present: all, now: T0 + 400 });
  assert.equal(again.changed, false); assert.equal(again.shown[0].waitingSince, T0);
  // Its first frame arrives.
  r = settleStage({ shown: again.shown, asked: [{ identity: 'close' }], ready: all, present: all, now: T0 + 700 });
  assert.equal(r.shown[0].identity, 'close'); assert.equal(r.shown[0].waitingFor, null);
  assert.deepEqual(r.cuts, [{ place: 0, from: 'main', to: 'close' }]);
});

test('the hold never lasts longer than a second and a half', () => {
  const held = [{ identity: 'main', waitingFor: 'close', waitingSince: T0 }];
  const never = (id) => id !== 'close';
  assert.equal(settleStage({ shown: held, asked: [{ identity: 'close' }], ready: never, present: all, now: T0 + WAIT_FOR_FIRST_FRAME_MS - 1 }).shown[0].identity, 'main');
  assert.equal(settleStage({ shown: held, asked: [{ identity: 'close' }], ready: never, present: all, now: T0 + WAIT_FOR_FIRST_FRAME_MS }).shown[0].identity, 'close');
  assert.ok(WAIT_FOR_FIRST_FRAME_MS <= 1500);
});

test('changing your mind while holding goes to the newest camera asked for', () => {
  const held = [{ identity: 'main', waitingFor: 'close', waitingSince: T0 }];
  const r = settleStage({ shown: held, asked: [{ identity: 'side' }], ready: (id) => id === 'side' || id === 'main', present: all, now: T0 + 200 });
  assert.equal(r.shown[0].identity, 'side');
  // Or back to the camera that is on air: the hold is simply dropped.
  const back = settleStage({ shown: held, asked: [{ identity: 'main' }], ready: all, present: all, now: T0 + 200 });
  assert.equal(back.shown[0].identity, 'main'); assert.equal(back.shown[0].waitingFor, null); assert.deepEqual(back.cuts, []);
});

test('a camera that leaves while on air gives way at once, picture or not', () => {
  const shown = [{ identity: 'close', waitingFor: null, waitingSince: 0 }];
  const r = settleStage({ shown, asked: [{ identity: 'main' }], ready: () => false, present: (id) => id === 'main', now: T0 });
  assert.equal(r.shown[0].identity, 'main', 'nothing to hold on: the camera on air has gone');
});

test('nothing to show for a place leaves what is there', () => {
  const shown = [{ identity: 'main', waitingFor: null, waitingSince: 0 }];
  assert.equal(settleStage({ shown, asked: [{ identity: null }], ready: all, present: all, now: T0 }).shown[0].identity, 'main');
  assert.equal(settleStage({ shown, asked: [{ identity: 'ghost' }], ready: all, present: (id) => id === 'main', now: T0 }).shown[0].identity, 'main', 'a camera that is not in the show is not cut to');
  // First picture on an empty stage.
  const first = settleStage({ shown: [], asked: [{ identity: 'main' }], ready: () => false, present: all, now: T0 });
  assert.equal(first.shown[0].identity, 'main', 'an empty place takes its camera without waiting: there is nothing to hold');
});

test('Versus: each place settles by itself', () => {
  const shown = [{ identity: 'a-main', waitingFor: null, waitingSince: 0 }, { identity: 'b-main', waitingFor: null, waitingSince: 0 }];
  const r = settleStage({ shown, asked: [{ identity: 'a-close' }, { identity: 'b-main' }], ready: all, present: all, now: T0 });
  assert.equal(r.shown[0].identity, 'a-close'); assert.equal(r.shown[1], shown[1], 'the other half is untouched');
  assert.equal(r.cuts.length, 1);
});

test('every transition starts on the old picture and ends on the new one', () => {
  for (const type of TRANSITION_KEYS) {
    const end = phoneTransition(type, 1);
    assert.equal(end.opacity, 1, `${type} ends fully there`);
    assert.ok(Math.abs(end.dx) < 1e-9 && Math.abs(end.dy) < 1e-9 && Math.abs(end.scale - 1) < 1e-9, `${type} ends in place`);
    assert.ok(end.veil < 1e-6, `${type} ends with nothing over the picture`);
    if (type === 'cut') continue;
    const start = phoneTransition(type, 0);
    const hidden = start.opacity === 0 || Math.abs(start.dx) >= 1 || Math.abs(start.dy) >= 1;
    assert.ok(hidden, `${type} starts with the incoming picture out of sight`);
    for (let k = 0; k <= 20; k += 1) {
      const f = phoneTransition(type, k / 20);
      for (const v of [f.opacity, f.dx, f.dy, f.scale, f.veil]) assert.ok(Number.isFinite(v), `${type} is a number at every step`);
      assert.ok(f.opacity >= 0 && f.opacity <= 1 && f.veil >= 0 && f.veil <= 1);
    }
  }
  // A fade is half way at half way.
  assert.ok(Math.abs(phoneTransition('fade', 0.5).opacity - 0.5) < 1e-9);
  // An unknown kind is a cut.
  assert.deepEqual(phoneTransition('explode', 0.3), phoneTransition('cut', 0.3));
});

test('a look crosses to the phone as the same table the website draws from', () => {
  assert.equal(nativeLook(null), null);
  assert.equal(nativeLook({ lut: 'none', strength: 1 }), null);
  assert.equal(nativeLook({ lut: 'mono', strength: 0 }), null, 'a look at nought is no look');
  assert.equal(nativeLook({ lut: 'not-a-look', strength: 1 }), null);
  for (const name of LOOK_NAMES.filter((n) => n !== 'none')) {
    const l = nativeLook({ lut: name, strength: 0.75 });
    assert.equal(l.size, 17); assert.equal(l.strength, 0.75);
    const bytes = Buffer.from(l.table, 'base64');
    assert.equal(bytes.length, 17 * 17 * 17 * 4, `${name}: one RGBA value per entry of the table`);
    // Spot check against the reference: red 8, green 4, blue 12 of 17.
    const lut = builtInLook(name).lut; const n = 17; const [i, j, k] = [8, 4, 12];
    const want = sampleLut(lut, i / (n - 1), j / (n - 1), k / (n - 1)).map((v) => Math.round(v * 255));
    const at = (j * n * n + (k * n + i)) * 4;
    assert.deepEqual([bytes[at], bytes[at + 1], bytes[at + 2]], want, `${name}: tile ${k}, column ${i}, row ${j} is that colour`);
    assert.equal(bytes[at + 3], 255);
  }
  assert.equal(nativeLook({ lut: 'mono', strength: 1 }).table, nativeLook({ lut: 'mono', strength: 0.3 }).table, 'the table is made once per look, whatever the strength');
  for (const a of [[], [1], [1, 2], [1, 2, 3], [250, 251, 252, 253, 254, 255]]) assert.equal(toBase64(Uint8Array.from(a)), Buffer.from(a).toString('base64'));
});

// ── the Kotlin, read as text: what it must and must not do ───────────
test('the look can never cost the picture', () => {
  const k = read('native/modules/loud-camera/android/src/main/java/livekit/org/webrtc/LoudLookDrawer.kt');
  const shader = k.slice(k.indexOf('private const val FRAGMENT'));
  // WebRTC's drawer rewrites the text "sample(" for two of the three
  // forms a frame arrives in. One use of it, the picture read, and no more.
  assert.equal((shader.match(/sample\(/g) || []).length, 1, 'only the picture read may be called sample(');
  assert.match(shader, /vec4 px = sample\(tc\);/);
  assert.match(k, /catch \(e: Throwable\) \{\s*failed = true/, 'any failure drops the look for good');
  assert.match(k, /with\(plain\)/, 'and the plain drawer carries on');
  assert.match(k, /private val plain = GlRectDrawer\(\)/);
  assert.match(k, /table\.size != size \* size \* size \* 4/, 'a table of the wrong size is not a look');
  assert.match(k, /^package livekit\.org\.webrtc$/m, 'in WebRTC\'s package, because the drawer it wraps is not public');
  const view = read('native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudVideoView.kt');
  assert.match(view, /drawer \?: GlRectDrawer\(\)/, 'a phone that cannot build the look drawer still gets a picture');
  // The sum is the website's, term for term.
  const web = read('lib/pipeline/lutGl.js');
  for (const line of ['float blue = c.b * (n - 1.0);', 'float b0 = floor(blue);', 'float b1 = min(b0 + 1.0, n - 1.0);', 'vec2 inner = (c.rg * (n - 1.0) + 0.5) / n;', 'return mix(s0, s1, fb);']) {
    assert.ok(web.includes(line), `the website has: ${line}`);
    assert.ok(shader.includes(line), `the phone has: ${line}`);
  }
});

test('the video view draws on a TextureView, keeps its camera, and lets go cleanly', () => {
  const k = read('native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudVideoView.kt');
  assert.match(k, /TextureView\(context\)/, 'a view that is in the window, so it stacks and fades');
  assert.doesNotMatch(k, /SurfaceViewRenderer/, 'not the SurfaceView that paints black on every change of camera');
  assert.match(k, /webrtc\.getTrack\(pc, id\) as\? VideoTrack/);
  assert.match(k, /next\.addSink\(r\)/);
  assert.match(k, /done\.await\(400, TimeUnit\.MILLISECONDS\)/, 'letting go of the surface is waited for, never for long');
  assert.match(k, /fun dispose\(\)/);
  const m = read('native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudVideoViewModule.kt');
  assert.match(m, /Name\("LoudVideoView"\)/);
  assert.match(m, /OnViewDestroys \{ view: LoudVideoView ->\s*view\.dispose\(\)/);
  assert.match(read('native/modules/loud-camera/expo-module.config.json'), /app\.loudentify\.loudcamera\.LoudVideoViewModule/);
});

test('the app falls back to LiveKit\'s view by itself, and says so', () => {
  const c = read('native/src/player/CameraView.js');
  assert.match(c, /requireOptionalNativeModule\('LoudVideoView'\)/, 'an app without the view does not crash looking for it');
  assert.match(c, /FIRST_FRAME_TRIAL_MS/);
  assert.match(c, /if \(!pub\?\.track \|\| pub\.isMuted\) return;/, 'a camera that is not sending is not counted against the view');
  assert.match(c, /report\('video_view_fallback'/);
  assert.match(c, /if \(what !== 'look'\) \{ failures \+= 1; setStock\(true\); \}/, 'a look that will not draw is not a reason to change views');
  assert.match(c, /failures < 2/, 'two failures and every camera uses LiveKit\'s view');
  const s = read('native/src/player/ProgramStage.js');
  assert.match(s, /ready: \(id\) => !own \|\| ready\.current\.has\(id\)/, 'with LiveKit\'s view a cut goes at once, as it always did');
  assert.match(s, /useNativeDriver: true/);
  // Both screens that draw a show use it.
  assert.match(read('native/src/player/LiveRoom.js'), /<ProgramStage/);
  assert.match(read('native/src/ui/Stage.js'), /<ProgramStage/);
});
