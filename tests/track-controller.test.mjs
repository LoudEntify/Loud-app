// tests/track-controller.test.mjs
// ─────────────────────────────────────────────────────────────
// 1 December: "As I play the backing track the app appears to be
// lagging, with buttons not being responsive as they should."
//
// Each screen that showed the track ran its own timer, re-sent the
// mixer configuration to the phone on every tick of anyone's timer, and
// redrew itself in full each time. This file COUNTS that work, with the
// real store and the real rules and a fake phone, so "it no longer does
// that" is a number and not a sentence.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createTrackController } from '../native/src/trackController.js';
import * as store from '../native/src/backingTrackHost.js';
import * as rules from '../lib/audio/tracks.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HASH = 'd'.repeat(64);
const settle = () => new Promise((r) => setImmediate(r));

/** A phone that counts what it is asked, and plays a track at real speed when told to. */
function fakePhone({ duration = 200, rate = 44100 } = {}) {
  const calls = { load: 0, config: [], state: 0, unload: 0 };
  const phone = { position: 0, playing: false, loaded: false, monitorError: null, onAir: false, failLoad: null };
  return {
    calls,
    phone,
    native: {
      loadBackingTrack: async () => {
        calls.load += 1;
        if (phone.failLoad) return phone.failLoad;
        phone.loaded = true; phone.position = 0; phone.playing = false;
        return { ok: true, sampleRate: rate, durationSeconds: duration };
      },
      setBackingTrack: async (config) => {
        calls.config.push(config);
        if (Number.isFinite(config.seekSeconds)) phone.position = config.seekSeconds;
        phone.playing = Boolean(config.playing) && phone.position < duration;
        return { ok: true, positionSeconds: phone.position, monitorError: phone.monitorError };
      },
      backingTrackState: async () => {
        calls.state += 1;
        return {
          loaded: phone.loaded, positionSeconds: phone.position, durationSeconds: duration,
          playing: phone.playing, ended: phone.position >= duration, reachingBroadcast: phone.onAir,
          monitorError: phone.monitorError,
        };
      },
      unloadBackingTrack: async () => { calls.unload += 1; phone.loaded = false; phone.playing = false; },
    },
  };
}

/** A clock the test turns by hand. */
function fakeTimers() {
  const live = new Map();
  let next = 1;
  return {
    live,
    api: { set: (fn, ms) => { const id = next++; live.set(id, { fn, ms }); return id; }, clear: (id) => { live.delete(id); } },
    async fire() { for (const { fn } of [...live.values()]) await fn(); await settle(); },
  };
}

function setup(opts = {}) {
  store.resetBackingTrackHost();
  const f = fakePhone(opts);
  const timers = fakeTimers();
  let delayMs = opts.delayMs ?? 0;
  const delayListeners = new Set();
  const controller = createTrackController({
    host: {
      get: store.getBackingTrackHost,
      setTransport: store.setTransport,
      setLoadedTrack: store.setLoadedTrack,
      setFacts: store.setTrackFacts,
      subscribeShape: store.subscribeBackingTrackShape,
    },
    native: f.native,
    rules,
    delay: { ms: () => delayMs, subscribe: (fn) => { delayListeners.add(fn); return () => delayListeners.delete(fn); }, load: () => {} },
    captureRate: 48000,
    timers: timers.api,
  });
  const setDelay = (ms) => { delayMs = ms; delayListeners.forEach((fn) => fn()); };
  const cue = () => controller.load({ path: 'file:///t', trackId: 't1', rowHash: HASH, fileHash: HASH, headphones: 'wired' });
  return { ...f, timers, controller, cue, setDelay, host: store.getBackingTrackHost };
}

test('one timer, however many screens are watching, and only while a track plays', async () => {
  const s = setup();
  // Five screens "mount": each one calls start(), as each hook does.
  for (let i = 0; i < 5; i += 1) s.controller.start();
  assert.equal(s.timers.live.size, 0, 'nothing is playing, so nothing is ticking');

  await s.cue();
  assert.equal(s.timers.live.size, 0, 'a cued track is paused: still no timer');

  await s.controller.togglePlay(); await settle();
  assert.equal(s.timers.live.size, 1, 'playing: exactly one timer for all five');
  assert.equal([...s.timers.live.values()][0].ms, 250);

  await s.controller.togglePlay(); await settle();
  assert.equal(s.timers.live.size, 0, 'paused: the timer is gone');
});

test('a song playing costs one read per tick and not one configuration message', async () => {
  const s = setup();
  for (let i = 0; i < 5; i += 1) s.controller.start();
  await s.cue();
  await s.controller.togglePlay(); await settle();

  const configsAfterPlay = s.calls.config.length;
  const readsBefore = s.calls.state;

  // Forty ticks: ten seconds of a song.
  for (let i = 0; i < 40; i += 1) { s.phone.position += 0.25; await s.timers.fire(); }

  assert.equal(s.calls.state - readsBefore, 40, 'one read of the playhead per tick');
  // The old hook re-sent the configuration on every position change, in
  // every mounted screen: 40 ticks x 5 screens x 5 screens = 1,000
  // messages to the phone for these ten seconds.
  assert.equal(s.calls.config.length, configsAfterPlay, 'and the phone is not re-told a configuration it already has');
  assert.ok(Math.abs(s.host().transport.positionS - 10) < 1e-9, 'the playhead still follows the phone');
});

test('a screen is not woken by the playhead; only the progress bar is', async () => {
  const s = setup();
  s.controller.start();
  await s.cue();

  let screenRenders = 0;
  let barRenders = 0;
  const offScreen = store.subscribeBackingTrackShape(() => { screenRenders += 1; });
  const offBar = store.subscribeBackingTrack(() => { barRenders += 1; });

  await s.controller.togglePlay(); await settle();
  assert.ok(screenRenders >= 1, 'pressing play does redraw the screen: the button changes');
  // The first read also reports that the artist can now hear it, which
  // a screen shows, so that one is a real change. Counted from after it.
  s.phone.position += 0.25; await s.timers.fire();
  const screenBefore = screenRenders;
  const barStart = barRenders;

  for (let i = 0; i < 40; i += 1) { s.phone.position += 0.25; await s.timers.fire(); }
  assert.equal(screenRenders, screenBefore, 'forty ticks of playhead: the screen is not redrawn once');
  assert.equal(barRenders - barStart, 40, 'the bar is redrawn on each, and only on each');

  // A playhead that did not move tells nobody at all.
  const barBefore = barRenders;
  await s.timers.fire(); await s.timers.fire();
  assert.equal(barRenders, barBefore);
  offScreen(); offBar();
});

test('the phone is told when the configuration really changes: play, pause, volume, a new delay', async () => {
  const s = setup({ delayMs: 0 });
  s.controller.start();
  await s.cue(); await settle();
  const base = s.calls.config.length;
  assert.equal(s.calls.config.at(-1).playing, false, 'a cued track is sent paused');

  await s.controller.togglePlay(); await settle();
  assert.equal(s.calls.config.length, base + 1);
  assert.equal(s.calls.config.at(-1).playing, true);

  s.controller.setVolume(0.3); await settle();
  assert.equal(s.calls.config.length, base + 2);
  assert.ok(s.calls.config.at(-1).trackGain < 0.8);

  // A delay measured while the track is playing reaches it at once.
  s.setDelay(86); await settle();
  assert.equal(s.calls.config.length, base + 3);
  assert.equal(s.calls.config.at(-1).delayMs, 86);

  // The same delay again is not a change.
  s.setDelay(86); await settle();
  assert.equal(s.calls.config.length, base + 3);

  await s.controller.togglePlay(); await settle();
  assert.equal(s.calls.config.at(-1).playing, false);
  // No configuration ever carries a seek unless a seek was asked for.
  assert.ok(s.calls.config.every((c) => !('seekSeconds' in c)));
});

test('a pause takes the playhead from where the phone actually stopped', async () => {
  const s = setup();
  s.controller.start();
  await s.cue();
  await s.controller.togglePlay(); await settle();
  s.phone.position = 12.25; await s.timers.fire();
  // The phone plays on a little past the last read before the pause lands.
  s.phone.position = 12.41;
  await s.controller.togglePlay(); await settle();
  assert.equal(s.host().transport.state, 'paused');
  assert.ok(Math.abs(s.host().transport.positionS - 12.41) < 1e-9, 'a cue dropped now is stamped with the real playhead');
});

test('a track that finishes ends, stops its timer, and plays again from the top', async () => {
  const s = setup({ duration: 5 });
  s.controller.start();
  await s.cue();
  await s.controller.togglePlay(); await settle();
  s.phone.position = 5; s.phone.playing = false;
  await s.timers.fire();
  assert.equal(s.host().transport.state, 'ended');
  assert.equal(s.timers.live.size, 0);
  assert.equal(s.calls.config.at(-1).playing, false, 'the phone is told it is no longer playing');

  await s.controller.togglePlay(); await settle();
  const seekIndex = s.calls.config.findIndex((c) => c.seekSeconds === 0);
  const playIndex = s.calls.config.length - 1;
  assert.ok(seekIndex >= 0 && seekIndex < playIndex, 'sent back to the top BEFORE it is told to play');
  assert.deepEqual([s.calls.config[seekIndex].playing, s.calls.config[playIndex].playing], [false, true]);
  assert.equal(s.host().transport.state, 'playing');
  assert.equal(s.host().transport.positionS, 0);
  assert.equal(s.timers.live.size, 1);
});

test('a seek reaches the phone as a seek, once', async () => {
  const s = setup();
  s.controller.start();
  await s.cue(); await settle();
  const base = s.calls.config.length;
  await s.controller.seek(30); await settle();
  assert.equal(s.calls.config.length, base + 1);
  assert.equal(s.calls.config.at(-1).seekSeconds, 30);
  assert.equal(s.host().transport.positionS, 30);
});

test('sound that fails under a playing track pauses it and says why, on every screen', async () => {
  const s = setup();
  s.controller.start();
  await s.cue();
  await s.controller.togglePlay(); await settle();
  s.phone.position = 8; s.phone.playing = false; s.phone.monitorError = 'the audio output stopped taking sound (code -6)';
  await s.timers.fire();
  assert.equal(s.host().transport.state, 'paused');
  assert.match(s.host().error, /The track stopped: the audio output stopped taking sound/);
  assert.equal(s.host().reach.heard, false);
  // Pressing play clears the message and tries again.
  s.phone.monitorError = null;
  await s.controller.togglePlay(); await settle();
  assert.equal(s.host().error, null);
});

test('whether viewers can hear it is read from the phone and shared', async () => {
  const s = setup();
  s.controller.start();
  await s.cue();
  await s.controller.togglePlay(); await settle();
  s.phone.position = 1; await s.timers.fire();
  assert.deepEqual({ ...s.host().reach }, { heard: true, onAir: false });
  s.phone.onAir = true; s.phone.position = 2; await s.timers.fire();
  assert.deepEqual({ ...s.host().reach }, { heard: true, onAir: true });
});

test('every refusal to load comes back as a sentence and is the shared error', async () => {
  const s = setup();
  const speaker = await s.controller.load({ path: 'p', trackId: 't', rowHash: HASH, fileHash: HASH, headphones: null });
  assert.equal(speaker.ok, false);
  assert.match(speaker.error, /Plug headphones in/);
  assert.equal(s.host().error, speaker.error);
  assert.equal(s.calls.load, 0, 'the phone is not asked to decode a track that may not play');

  const unverified = await s.controller.load({ path: 'p', trackId: 't', rowHash: undefined, fileHash: undefined, headphones: 'wired' });
  assert.match(unverified.error, /could not check/);

  s.phone.failLoad = { ok: false, error: 'that file has no audio in it' };
  assert.equal((await s.cue()).error, 'We could not read that track: that file has no audio in it.');

  // An older app answers with its own whole sentence, passed through as it is.
  s.phone.failLoad = { ok: false, outdated: true, error: 'This is an older version of the app.' };
  assert.equal((await s.cue()).error, 'This is an older version of the app.');

  s.phone.failLoad = null;
  const ok = await s.cue();
  assert.equal(ok.ok, true);
  assert.equal(s.host().error, null);
  assert.equal(s.host().transport.state, 'paused', 'and a loaded track arrives paused');
});

test('unloading clears everything, for every screen', async () => {
  const s = setup();
  s.controller.start();
  await s.cue();
  await s.controller.togglePlay(); await settle();
  await s.controller.unload(); await settle();
  assert.equal(s.calls.unload, 1);
  assert.equal(s.host().transport.state, 'empty');
  assert.equal(s.host().trackId, null);
  assert.equal(s.timers.live.size, 0);
  assert.deepEqual({ ...s.host().reach }, { heard: false, onAir: false });
});

test('screens use the still hook, and only small components use the moving one', () => {
  const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

  const hook = code('native/src/backingTrack.js');
  // One controller for the app, made once at module level.
  assert.equal((hook.match(/createTrackController\(/g) || []).length, 1);
  assert.match(hook, /^const controller = createTrackController\(/m);
  // The screen hook listens for shape; the readout hook for everything.
  const screenHook = hook.slice(hook.indexOf('export function useBackingTrack'), hook.indexOf('export function useTrackPosition'));
  assert.match(screenHook, /useSyncExternalStore\(subscribeBackingTrackShape, getBackingTrackShapeVersion/);
  assert.ok(!/setInterval|useState|useRef/.test(hook), 'no timer and no state of its own in the hook file');
  assert.match(hook.slice(hook.indexOf('export function useTrackPosition')), /useSyncExternalStore\(subscribeBackingTrack, getBackingTrackVersion/);

  // The moving hook is used by the readout and nowhere else.
  for (const screen of ['native/app/settings/studio.js', 'native/app/settings/audio.js', 'native/app/artist/kit-check.js', 'native/src/kit/Steps.js', 'native/app/artist/console/[id].js', 'native/src/CuedTrackBar.js']) {
    const src = code(screen);
    assert.ok(!/useTrackPosition/.test(src), `${screen} does not subscribe to the playhead`);
    assert.ok(!/transport\.positionS/.test(src), `${screen} does not draw the playhead itself`);
  }
  assert.match(code('native/src/TrackReadout.js'), /const t = useTrackPosition\(\);/);
  assert.match(code('native/app/artist/console/[id].js'), /<TrackReadout dark cueHint/);

  // Settings → Audio no longer holds the ten-times-a-second meter at the
  // top of the screen.
  const audio = code('native/app/settings/audio.js');
  const screen = audio.slice(audio.indexOf('export default function AudioSettings'), audio.indexOf('function HearYourselfHere'));
  assert.ok(!/useAudioMeter\(|useMeter\(/.test(screen), 'the screen itself does not subscribe to the meter');
  assert.match(screen, /<AudioMeterProvider enabled=\{focused\}>/);
  assert.match(audio, /function MicrophoneLevel\(\) \{\s*const meter = useMeter\(\);/);
});
