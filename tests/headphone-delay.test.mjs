// tests/headphone-delay.test.mjs
// ─────────────────────────────────────────────────────────────
// "Confirm if Headphone delay check is fully wired." — Korey, 30 Nov.
//
// It was not. The check measured a number and showed a sentence about
// it; the number lived in one screen's state, was lost on leaving the
// screen, and nothing had ever read it. These tests pin the whole path:
// measured -> kept -> handed to the mixer -> applied to the track.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  delayRecord, usableDelayMs, describeStoredDelay, summariseCalibration, MAX_COMPENSATION_MS,
} from '../lib/audio/sync.js';
import { nativeTrackConfig, followStep, newTransport, loadTrack, togglePlay } from '../lib/audio/tracks.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

test('an accepted run becomes a record; a run that was not accepted becomes nothing', () => {
  // Twelve clicks, the first two discarded, answers 86 ms late give or take.
  const offsets = [120, 110, 84, 88, 86, 85, 87, 86, 90, 83, 86, 86];
  const result = summariseCalibration(offsets);
  assert.equal(result.accepted, true);

  const rec = delayRecord(result, 1_700_000_000_000);
  assert.deepEqual(rec, { ms: Math.round(result.compensationMs), at: 1_700_000_000_000 });
  assert.equal(usableDelayMs(rec), rec.ms);

  assert.equal(delayRecord(summariseCalibration([null, null, null, null, null, null, null, null, null, null, null, null]), 1), null);
  assert.equal(delayRecord(summariseCalibration(offsets, { cancelled: true }), 1), null);
  assert.equal(delayRecord(null, 1), null);
  assert.equal(delayRecord({ accepted: true, compensationMs: NaN }, 1), null);
});

test('whatever is stored, the mixer is only ever given a sane delay', () => {
  assert.equal(usableDelayMs(null), 0);
  assert.equal(usableDelayMs({}), 0);
  assert.equal(usableDelayMs({ ms: 'abc' }), 0);
  assert.equal(usableDelayMs({ ms: -40 }), 0);
  assert.equal(usableDelayMs({ ms: 99999 }), MAX_COMPENSATION_MS, 'capped at what a real headset can be');
  assert.equal(delayRecord({ accepted: true, compensationMs: 99999 }, 1).ms, MAX_COMPENSATION_MS);
  assert.equal(delayRecord({ accepted: true, compensationMs: -3 }, 1).ms, 0);
});

test('the stored delay is described as what is in force, and ends in an action', () => {
  const none = describeStoredDelay(null, 0);
  assert.deepEqual([none.measured, none.line], [false, 'Not measured on this phone yet.']);
  assert.ok(none.action);

  const now = 1_700_000_000_000;
  assert.match(describeStoredDelay({ ms: 86, at: now - 10_000 }, now).line, /^86 ms measured, just now\. Your track is lined up/);
  assert.match(describeStoredDelay({ ms: 86, at: now - 5 * 60_000 }, now).line, /5 min ago/);
  assert.match(describeStoredDelay({ ms: 86, at: now - 3 * 3_600_000 }, now).line, /3 h ago/);
  assert.match(describeStoredDelay({ ms: 86, at: now - 4 * 86_400_000 }, now).line, /4 days ago/);
  assert.match(describeStoredDelay({ ms: 86, at: null }, now).line, /^86 ms measured\./);
});

test('the delay moves the broadcast copy of the track, by exactly that much', () => {
  const playing = togglePlay(loadTrack(newTransport(), { trackId: 't', durationS: 200 }));
  const cfg = nativeTrackConfig({ transport: playing, fileRate: 44100, captureRate: 48000, delayMs: usableDelayMs({ ms: 86 }) });
  assert.equal(cfg.delayMs, 86);

  // The artist is hearing sample 441000 (ten seconds in). Their voice
  // answering it arrives 86 ms later, so the track mixed under that
  // voice must be the track from 86 ms ago.
  const delaySamples = (cfg.delayMs / 1000) * 44100;
  const out = followStep(null, { head: 441000, delaySamples, ratio: cfg.ratio, count: 480, rate: 44100 });
  assert.ok(Math.abs(out.start - (441000 - 3792.6)) < 0.001);
  // With nothing measured it sits exactly on what the artist hears.
  assert.equal(followStep(null, { head: 441000, delaySamples: 0, ratio: cfg.ratio, count: 480, rate: 44100 }).start, 441000);
});

test('the phone keeps the measurement, on the phone, and every screen reads the same one', () => {
  const store = code('native/src/headphoneDelay.js');
  assert.match(store, /from '@react-native-async-storage\/async-storage'/);
  assert.match(store, /delayRecord\(result, nowMs\)/, 'only an accepted run is kept');
  assert.match(store, /if \(!next\) return null;/, 'and a failed re-run leaves the old one in place');
  assert.match(store, /AsyncStorage\.setItem\(KEY, JSON\.stringify\(next\)\)/);
  assert.match(store, /useSyncExternalStore\(subscribeHeadphoneDelay/);

  const settings = code('native/app/settings/audio.js');
  assert.match(settings, /await saveHeadphoneDelay\(r\.result\)/, 'the settings screen saves what it measures');
  assert.match(settings, /describeStoredDelay\(storedDelay, Date\.now\(\)\)/, 'and shows what is in force, run or no run');
  assert.match(settings, /clearHeadphoneDelay\(\)/, 'and can forget it, for new earphones');
  // The sentence that sent people to a screen that does not need to be open.
  assert.ok(!/It needs the camera/.test(settings));

  const hook = code('native/src/backingTrack.js');
  assert.match(hook, /const delayMs = usableDelayMs\(useHeadphoneDelay\(\)\)/);
  // The track's one owner listens to the delay store, so a new
  // measurement reaches a track that is already playing. (That it does
  // is run in tests/track-controller.test.mjs.)
  assert.match(hook, /delay: \{ ms: headphoneDelayMs, subscribe: subscribeHeadphoneDelay, load: loadHeadphoneDelay \}/);
});

test('the clicks and the track leave by the same route and are timed by the same follower', () => {
  const K = 'native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera';
  const cal = code(`${K}/LoudSyncCalibration.kt`);
  const track = code(`${K}/LoudBackingTrack.kt`);
  // Same player, so the output latency in the measurement is the output
  // latency of the thing being corrected.
  assert.match(cal, /private val playout = LoudPlayout\(\)/);
  assert.match(track, /private val playout = LoudPlayout\(\)/);
  assert.match(cal, /val head = playout\.headSample\(\)/, 'answers are timed against the clicks\' own playhead');
  assert.ok(!/System\.nanoTime|elapsedRealtime/.test(cal), 'not against a wall clock that knows nothing of the audio output');
  assert.match(cal, /if \(!followSynced \|\| abs\(head - est\) > resync\) est = head/);
  assert.match(cal, /c\.followLeak/);

  const js = code('native/src/syncCalibration.js');
  assert.match(js, /nativeSyncConfig\(sampleRate, bandpassCoefficients\)/);
  assert.match(js, /followResyncMs: MIX_FOLLOW\.resyncMs/);
  assert.match(js, /followLeak: MIX_FOLLOW\.leak/);
  // A run that could not make a sound is not twelve answers nobody gave.
  assert.match(cal, /"error" to failure/);
  assert.match(js, /if \(state\?\.error\) return \{ ok: false/);

  const mod = code(`${K}/LoudCameraModule.kt`);
  assert.match(mod, /followResyncMs/);
  assert.match(mod, /delayMs = f\("delayMs", d\.delayMs\)/, 'and the mixer receives the delay');
});

test('a show installs the vocal chain itself, before the microphone opens', () => {
  // The chain was installed by one screen, Settings → Audio. A show
  // started without visiting it had no chain: no saved sound, no meter,
  // and no backing track in the broadcast, since the track is mixed
  // inside the chain.
  const cam = code('native/src/cameraSession.js');
  const install = cam.indexOf('applyVocalChain(this.audioSettings)');
  const mic = cam.indexOf('setMicrophoneEnabled(true)');
  assert.ok(install > 0 && mic > install, 'the chain goes in first');
  // Settings that could not be read never overwrite a chain already set.
  assert.match(cam, /if \(this\.audioSettings \|\| !have\?\.configured\)/);
  assert.match(cam, /Your sound settings were not applied/, 'and a chain that fails is a warning, not the end of the show');

  const own = code('native/src/ownCamera.js');
  assert.match(own, /api\('\/api\/artist\/audio', \{ accessToken \}\)\.catch\(\(\) => null\)/);
  assert.match(own, /audioSettings: saved\?\.ok \? saved\.data\?\.settings : null/);
});
