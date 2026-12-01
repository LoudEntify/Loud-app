// tests/audio-meter.test.mjs
// ─────────────────────────────────────────────────────────────
// "There is no audio signal indicator." — Korey, 5 Nov.
//
// There is now, on both platforms, and these tests pin the part that
// must not differ between them: what a given level MEANS. A meter
// reading "good" on a laptop and "quiet" on a phone for the same voice
// is worse than no meter, because the artist would trust whichever they
// saw last.
// ─────────────────────────────────────────────────────────────

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  levelDb, meterFraction, describeLevel, describeReduction,
  LEVEL_BANDS, FLOOR_DB, CEILING_DB, REDUCTION_CEILING_DB, METER_POLL_MS,
  meterSource, describeNoInput, micCheck,
  micWatchStep, newMicWatch, meterBallistics, METER_FALL_PER_SECOND,
  DEAD_DB, MIC_PATIENCE_MS, MIC_DEAD_AFTER_MS, MIC_HOT_HOLD_MS,
} from '../lib/audio/meter.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('amplitude becomes dB the way the arithmetic says, and silence does not become a number', () => {
  assert.equal(levelDb(1), 0);
  // Half the amplitude is 6 dB down, which is the whole reason the meter
  // is logarithmic: on a raw 0..1 bar this would look like half volume.
  assert.ok(Math.abs(levelDb(0.5) + 6.02) < 0.01);
  assert.ok(Math.abs(levelDb(0.25) + 12.04) < 0.01);
  assert.equal(levelDb(0), -Infinity);
  assert.equal(levelDb(-0.5), levelDb(0.5), 'a negative sample is the same loudness');
  assert.equal(levelDb('nonsense'), -Infinity);
  assert.equal(levelDb(5), 0, 'nothing reads above full scale');
});

test('the bar covers floor to ceiling and clamps outside it', () => {
  assert.equal(meterFraction(CEILING_DB), 1);
  assert.equal(meterFraction(FLOOR_DB), 0);
  assert.equal(meterFraction(FLOOR_DB - 40), 0);
  assert.equal(meterFraction(CEILING_DB + 10), 1);
  assert.equal(meterFraction(-Infinity), 0, 'silence is the bottom of the bar, not a crash');
  const mid = meterFraction((FLOOR_DB + CEILING_DB) / 2);
  assert.ok(Math.abs(mid - 0.5) < 1e-9);
});

test('the verdict is judged on the peak, because an artist clips on their loudest word', () => {
  // An average that looks healthy with a peak at full scale is exactly
  // the case a meter has to catch.
  const hidden = describeLevel({ peak: 1, rms: 0.08 });
  assert.equal(hidden.band, 'clipping');
  assert.equal(hidden.ok, false);
  assert.ok(hidden.action, 'a problem band must carry the action that fixes it');

  const good = describeLevel({ peak: 0.25, rms: 0.08 });   // -12 dB peak
  assert.equal(good.band, 'good');
  assert.equal(good.ok, true);
  assert.equal(good.action, null, 'when the answer is yes there is nothing to do');

  assert.equal(describeLevel({ peak: 0.6, rms: 0.3 }).band, 'hot');
  assert.equal(describeLevel({ peak: 0.03, rms: 0.02 }).band, 'quiet');   // -30 dB peak
  assert.equal(describeLevel({ peak: 0.003, rms: 0.002 }).band, 'silent'); // -50 dB: room noise, not a person
  assert.equal(describeLevel({ peak: 0, rms: 0 }).band, 'silent');
  assert.equal(describeLevel().band, 'silent', 'no reading at all is silence, not an error');
});

test('every band is reachable, ordered, and says something', () => {
  // Loudest first, so the first match wins; an out-of-order band would
  // silently shadow the ones below it.
  for (let i = 1; i < LEVEL_BANDS.length; i += 1) {
    assert.ok(LEVEL_BANDS[i].from < LEVEL_BANDS[i - 1].from, `${LEVEL_BANDS[i].key} is out of order`);
  }
  assert.equal(LEVEL_BANDS[LEVEL_BANDS.length - 1].from, -Infinity, 'the last band must catch everything');
  for (const b of LEVEL_BANDS) {
    assert.ok(b.line && b.line.length > 0, `${b.key} has no line`);
    assert.equal(b.key === 'good', b.action === null, `${b.key}: only "good" has no action`);
  }
  // And each band is actually produced by some reading.
  const seen = new Set([1, 0.6, 0.25, 0.03, 0].map((p) => describeLevel({ peak: p }).band));
  for (const b of LEVEL_BANDS) assert.ok(seen.has(b.key), `${b.key} is unreachable`);
});

test('the bar follows the average and the notch marks the peak', () => {
  const m = describeLevel({ peak: 0.5, rms: 0.1 });
  assert.ok(m.peakFraction > m.fraction, 'the peak sits above the bar');
  assert.ok(Math.abs(m.peakDb + 6.02) < 0.01);
  assert.ok(Math.abs(m.rmsDb + 20) < 0.01);
});

test('compression is shown by what it is doing, not by its settings', () => {
  const idle = describeReduction(0);
  assert.equal(idle.working, false);
  assert.equal(idle.fraction, 0);
  assert.match(idle.line, /Not compressing/);

  const working = describeReduction(3);
  assert.equal(working.working, true);
  assert.ok(Math.abs(working.fraction - 3 / REDUCTION_CEILING_DB) < 1e-9);
  assert.match(working.line, /3\.0 dB/);

  // Past the ceiling the bar stops but the number keeps telling the truth.
  const heavy = describeReduction(30);
  assert.equal(heavy.fraction, 1);
  assert.match(heavy.line, /more than a voice usually needs/);

  assert.equal(describeReduction(-5).db, 0, 'negative reduction is not a thing');
  assert.equal(describeReduction(undefined).db, 0);
});

test('the poll rate is slower than the audio and that costs nothing', () => {
  // The native loop runs at 100 frames a second and HOLDS its peak until
  // read, so a slower poll reports the loudest frame since last time
  // rather than whichever one it landed on.
  assert.ok(METER_POLL_MS >= 50 && METER_POLL_MS <= 200);

  const kt = readFileSync(resolve(ROOT, 'native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudVocalChain.kt'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

  // The peak is held and cleared by the read, which is what makes the
  // slow poll lossless.
  assert.match(kt, /fun meter\(\)/);
  assert.match(kt, /levelPeak = 0f/);
  assert.match(kt, /if \(framePeak > levelPeak\)/);

  // And the loop runs on `configured`, never on the effects switch, so
  // the meter works with effects off. An `enabled` field here would mean
  // a level the artist can only see after switching processing on.
  assert.match(kt, /if \(!configured \|\| numBands != 1\) return/);
  assert.ok(!/private var enabled\b/.test(kt), 'the effects switch is the crossfade, not a flag');
});

test('lib/audio/meter.js names no platform', () => {
  const src = readFileSync(resolve(ROOT, 'lib/audio/meter.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const word of ['AudioContext', 'react', 'expo-', 'livekit', 'window.', 'document.', 'require(']) {
    assert.ok(!src.toLowerCase().includes(word.toLowerCase()), `lib/audio/meter.js names ${word}`);
  }
  assert.ok(!/from\s+'/.test(src), 'it imports nothing');
});

// ── The meter works when nothing is broadcasting (8 Nov) ─────
// The whole indicator was built on LoudVocalChain, which is LiveKit's
// capture post-processor: it sees frames only while a show is
// publishing. So the two screens that show a meter — Settings → Audio
// and Kit Check, neither of which broadcasts — had a bar that never
// moved, and the headphone delay check refused with "the audio chain is
// not running yet". These pin the arbitration that fixes it.

test('which microphone to believe turns on frames arriving, not on the chain being installed', () => {
  // The bug in one assertion: installed is not capturing. The
  // post-processor stays attached for the life of the process once a
  // show has run, so an installed chain with no frames was reported as
  // the live source for the rest of the session.
  assert.equal(meterSource({ installed: true, capturing: false }), 'microphone');
  assert.equal(meterSource({ installed: true, capturing: true }), 'broadcast');
  assert.equal(meterSource({ installed: false, capturing: false }), 'microphone');
  assert.equal(meterSource(null), 'microphone');
  assert.equal(meterSource(undefined), 'microphone');
  // Nothing about a chain that claims to be capturing while not installed.
  assert.equal(meterSource({ capturing: true }), 'microphone');
});

test('a microphone that cannot be read ends in a result or an action, never in a build fact', () => {
  const show = describeNoInput('your show is using the microphone');
  assert.equal(show.line, 'Your show is using the microphone.');
  assert.equal(show.action, 'Check it from the console instead');

  // The native side's own wording already names the step here, so a
  // second one would say the same thing twice.
  const perm = describeNoInput('the microphone could not be opened; check the app’s microphone permission');
  assert.equal(perm.action, null);
  assert.match(perm.line, /^The microphone could not be opened/);
  assert.match(perm.line, /\.$/);

  const nothing = describeNoInput(null);
  assert.equal(nothing.line, 'No microphone reading yet.');
  assert.equal(nothing.action, null);
  assert.equal(describeNoInput('   ').line, 'No microphone reading yet.');
});

test('the Kit Check mic row is patient about silence and immediate about clipping', () => {
  const at = (peak, rms) => describeLevel({ peak, rms });

  // Nobody has sung yet. A screen that has just opened has not found a
  // problem; it has not looked.
  assert.equal(micCheck({ level: at(0.003, 0.001), samples: 1 }).status, 'checking');
  assert.equal(micCheck({ level: at(0.003, 0.001), samples: 20 }).status, 'fix');

  // Loud is worth saying at once: the artist is making the sound that
  // clips right now and can hear what they changed.
  const loud = micCheck({ level: at(0.99, 0.5), samples: 1 });
  assert.equal(loud.status, 'fix');
  assert.match(loud.detail, /Too loud/);

  assert.equal(micCheck({ level: at(0.2, 0.1), samples: 1 }).status, 'ready');

  // Blocked beats everything: there is no level to judge.
  const blocked = micCheck({ level: at(0.2, 0.1), samples: 99, blocked: describeNoInput('your show is using the microphone') });
  assert.equal(blocked.status, 'fix');
  assert.match(blocked.detail, /console/);

  // And with nothing at all, it is still listening rather than failing.
  assert.equal(micCheck({}).status, 'checking');
  assert.equal(micCheck().status, 'checking');
});

test('both Kit Checks ask micWatchStep rather than deciding for themselves', () => {
  const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const web = code('components/artist/KitCheckScreen.jsx');
  // The phone's kit check is a route and its steps since 1 December
  // (tests/kit-steps.test.mjs): the rows are in the route, the meter
  // and the verdict are drawn by the microphone step.
  const phone = `${code('native/app/artist/kit-check.js')}\n${code('native/src/kit/Steps.js')}`;

  for (const [name, src] of [['the browser', web], ['the phone', phone]]) {
    assert.match(src, /micWatchStep\(/, `${name} calls micWatchStep`);
    assert.ok(!/band === 'hot'/.test(src), `${name} judges the band itself`);
  }

  // The phone's row asked the artist to vouch for their own microphone.
  // That is the circles Korey reported, and docs/CLAUDE.md §5 asks for a
  // watch on the raw input rather than a signature.
  const row = phone.match(/\{ key: 'mic_signal'[^}]*\}/);
  assert.ok(row, "the phone has a mic_signal row");
  assert.ok(!/confirm:/.test(row[0]), 'the mic row no longer has a Confirm button');

  // "The audio signal indicator does not show signs audio is entering"
  // (Korey, 30 Nov). The row had a sentence and no meter at all.
  assert.match(phone, /<LevelMeter[^>]*testID="kit-mic-meter"/, 'the phone\'s mic row draws a level meter');
});

test('the mic row makes up its mind over seconds, not over one reading', () => {
  const at = (peak, rms = peak / 2) => describeLevel({ peak, rms });
  const VOICE = at(0.2);          // good
  const GAP = at(0.004);          // between syllables: room tone, alive but not a voice
  const DEAD = at(0);             // nothing at all
  const feed = (watch, level, from, to, every = 100) => {
    let w = watch;
    for (let t = from; t <= to; t += every) w = micWatchStep(w, { level, nowMs: t });
    return w;
  };

  // A screen that has just opened has not found a problem; it has not
  // looked yet.
  let w = feed(newMicWatch(), GAP, 0, 4000);
  assert.equal(w.status, 'checking');
  assert.equal(w.detail, 'Say a few words');

  // One syllable and it is ready, and it STAYS ready through the gap
  // after it. This is the flicker: the old row said "No signal" between
  // every two words, ten times a second.
  w = micWatchStep(w, { level: VOICE, nowMs: 4100 });
  assert.equal(w.status, 'ready');
  w = feed(w, GAP, 4200, 30000);
  assert.equal(w.status, 'ready', 'a singer breathing is not a microphone failing');

  // A microphone that goes dead, not quiet, is a cable that fell out.
  w = feed(w, DEAD, 30100, 30100 + MIC_DEAD_AFTER_MS - 200);
  assert.equal(w.status, 'ready', 'not on the first dead second');
  w = feed(w, DEAD, 30100 + MIC_DEAD_AFTER_MS, 30100 + MIC_DEAD_AFTER_MS + 400);
  assert.equal(w.status, 'fix');
  assert.match(w.detail, /stopped sending/);
  // And it recovers when the voice comes back.
  w = micWatchStep(w, { level: VOICE, nowMs: 60000 });
  assert.equal(w.status, 'ready');
});

test('silence is only called a problem after the patience runs out, and says which silence', () => {
  const at = (peak) => describeLevel({ peak, rms: peak / 2 });
  let w = newMicWatch();
  for (let t = 0; t <= MIC_PATIENCE_MS; t += 100) w = micWatchStep(w, { level: at(0), nowMs: t });
  assert.equal(w.status, 'checking');
  w = micWatchStep(w, { level: at(0), nowMs: MIC_PATIENCE_MS + 100 });
  assert.equal(w.status, 'fix');
  assert.match(w.detail, /No signal from the microphone/);

  // Room noise but no voice is a different sentence from nothing at all.
  let room = newMicWatch();
  for (let t = 0; t <= MIC_PATIENCE_MS + 100; t += 100) room = micWatchStep(room, { level: at(0.004), nowMs: t });
  assert.match(room.detail, /Only room noise/);
  assert.ok(levelDb(0.004) > DEAD_DB, 'room tone is above the dead line');
});

test('too loud is said at once and held long enough to read; too quiet is held too', () => {
  const at = (peak) => describeLevel({ peak, rms: peak / 2 });
  let w = micWatchStep(newMicWatch(), { level: at(0.99), nowMs: 0 });
  assert.equal(w.status, 'fix');
  assert.match(w.detail, /Too loud/);
  // Still up a second later, though the reading is fine now.
  w = micWatchStep(w, { level: at(0.2), nowMs: 1000 });
  assert.equal(w.status, 'fix');
  // And gone once it has been readable, back to a good level.
  w = micWatchStep(w, { level: at(0.2), nowMs: MIC_HOT_HOLD_MS + 100 });
  assert.equal(w.status, 'ready');
  assert.equal(w.detail, 'Good level.');

  // A quiet voice: the advice does not swap sentences between syllables.
  let q = newMicWatch();
  for (let t = 0; t <= MIC_PATIENCE_MS + 100; t += 100) q = micWatchStep(q, { level: at(0.02), nowMs: t });
  assert.match(q.detail, /Quiet\. You will be hard to hear/);
  q = micWatchStep(q, { level: at(0.004), nowMs: MIC_PATIENCE_MS + 300 });
  assert.match(q.detail, /Quiet\. You will be hard to hear/, 'held through the gap');
});

test('a microphone that cannot be read forgets what it heard', () => {
  const at = (peak) => describeLevel({ peak, rms: peak / 2 });
  let w = micWatchStep(newMicWatch(), { level: at(0.2), nowMs: 0 });
  assert.equal(w.status, 'ready');
  w = micWatchStep(w, { blocked: describeNoInput('your show is using the microphone'), nowMs: 100 });
  assert.equal(w.status, 'fix');
  assert.match(w.detail, /console/);
  assert.equal(w.heardAt, null, 'a refused microphone is not one that was fine a moment ago');

  // No reading at all changes nothing.
  const fresh = newMicWatch();
  assert.equal(micWatchStep(fresh, { nowMs: 5 }), fresh);
  assert.ok(Object.isFrozen(w));
});

test('the bar rises at once and falls slowly', () => {
  assert.equal(meterBallistics(0.2, 0.8, 100), 0.8, 'up immediately');
  const fallen = meterBallistics(0.8, 0, 100);
  assert.ok(Math.abs(fallen - (0.8 - METER_FALL_PER_SECOND * 0.1)) < 1e-9, 'down at the stated rate');
  assert.equal(meterBallistics(0.05, 0, 1000), 0, 'and never below the reading');
  assert.equal(meterBallistics(NaN, 0.5, 100), 0.5);
  assert.equal(meterBallistics(0.5, NaN, 0), 0.5);
  assert.equal(meterBallistics(0.5, 7, 10), 1, 'clamped');
});

test('the phone asks for the microphone, which nothing did before', () => {
  const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  // RECORD_AUDIO was declared and never requested. On Android a
  // declaration is not a grant, so the standalone meter could never open
  // the microphone on a fresh install.
  const perm = code('native/src/micPermission.js');
  assert.match(perm, /PermissionsAndroid\.request\(PermissionsAndroid\.PERMISSIONS\.RECORD_AUDIO/);
  assert.match(perm, /NEVER_ASK_AGAIN/, 'and it knows when only the phone\'s settings can help');
  assert.match(perm, /Linking\.openSettings\(\)/);

  const hook = code('native/src/audioMeter.js');
  assert.match(hook, /ensureMicPermission\(\)/, 'the meter asks before it opens the microphone');
  assert.match(hook, /askedOnce\.current = true/, 'once by itself, and after that only from a button');
  assert.match(hook, /RETRY_MS = 2000/, 'and a refused microphone is retried every two seconds, not every tick');

  // Both screens that show a meter offer the button.
  assert.match(code('native/app/settings/audio.js'), /meter\.blocked\?\.kind === 'permission'/);
  assert.match(code('native/src/kit/Steps.js'), /kind === 'permission'/);
  assert.match(code('native/src/kit/Steps.js'), /onPress=\{meter\.askForMicrophone\}/);
  // And the delay check, which listens through the same microphone.
  assert.match(code('native/src/syncCalibration.js'), /await ensureMicPermission\(\)/);
});
