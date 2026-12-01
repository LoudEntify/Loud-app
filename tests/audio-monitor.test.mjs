// tests/audio-monitor.test.mjs
// ─────────────────────────────────────────────────────────────
// "When tuning the audio settings for the mic we need to be able to
// hear the effect on our voice. In Settings we should be able to hear
// our voice, and in Kit Check as well, and there should be a toggle in
// both." — Korey, 30 Nov.
//
// The sound is made on the phone and can only be judged there. What
// can be pinned here: every sentence the switch can say, that both
// screens draw the same switch, that what is heard goes through the
// same chain a show uses, and that it can never reach the broadcast.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describeMonitor, monitorAvailable, MONITOR_TITLE } from '../lib/audio/monitor.js';
import { describeAudioDiagnostics } from '../lib/audio/diagnostics.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const K = 'native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera';
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

test('the switch is only usable while this screen has the microphone open', () => {
  assert.equal(monitorAvailable({ source: 'microphone', blocked: null }), true);
  assert.equal(monitorAvailable({ source: 'microphone', blocked: { line: 'x' } }), false, 'not while the microphone is refused');
  assert.equal(monitorAvailable({ source: 'broadcast', blocked: null }), false, 'not during a show');
  assert.equal(monitorAvailable({ source: 'none' }), false);
  assert.equal(monitorAvailable(null), false);
});

test('on: it says so, and says the truth about Bluetooth', () => {
  const wired = describeMonitor({ on: true, route: 'wired' });
  assert.deepEqual([wired.on, wired.confirm], [true, null]);
  assert.match(wired.line, /hearing yourself, with your settings on it/);

  const bt = describeMonitor({ on: true, route: 'bluetooth' });
  assert.match(bt.line, /arrives late/);
  assert.match(bt.line, /Wired earphones are better/);
});

test('every refusal is a sentence the artist can act on', () => {
  // No earphones the phone can see. The artist may say they are in:
  // an adapter the phone does not recognise and an emulator both look
  // like a speaker, and testing has to be possible on both.
  const speaker = describeMonitor({ refused: { reason: 'speaker' } });
  assert.equal(speaker.on, false);
  assert.match(speaker.line, /earphones in first/);
  assert.match(speaker.line, /howls/);
  assert.equal(speaker.confirm, 'My earphones are in');

  assert.match(describeMonitor({ refused: { reason: 'live' } }).line, /Not while you are live/);
  assert.match(describeMonitor({ refused: { reason: 'closed' } }).line, /not open yet/);
  assert.match(describeMonitor({ refused: { reason: 'unavailable' } }).line, /newest version of the app/);
  assert.equal(describeMonitor({ refused: { reason: 'output', error: 'the audio output could not be opened' } }).line,
    'Your earphones would not play it: the audio output could not be opened.');
  assert.equal(describeMonitor({ refused: { reason: 'output' } }).line, 'Your earphones would not play it. Try again.');
  assert.equal(describeMonitor({ refused: {} }).confirm, null, 'only the speaker refusal offers the button');
});

test('off: why it went off by itself, or what it is for', () => {
  assert.equal(describeMonitor({ stoppedBecause: 'your earphones were unplugged' }).line, 'Turned off: your earphones were unplugged.');
  assert.equal(describeMonitor({ available: false }).line, 'Opens with the microphone.');
  assert.match(describeMonitor().line, /Hear your voice in your earphones/);
  assert.equal(MONITOR_TITLE, 'Hear yourself');
  // On wins over a stale refusal or reason.
  assert.equal(describeMonitor({ on: true, refused: { reason: 'live' }, stoppedBecause: 'x' }).on, true);
});

test('Settings and Kit Check draw the same switch', () => {
  const settings = code('native/app/settings/audio.js');
  const kit = code('native/app/artist/kit-check.js');
  const steps = code('native/src/kit/Steps.js');
  assert.match(settings, /<HearYourselfHere \/>/);
  assert.match(settings, /return <HearYourself meter=\{useMeter\(\)\} \/>;/);
  assert.match(steps, /<HearYourself dark meter=\{meter\} ensureChain=\{ensureChain\} \/>/);
  assert.match(kit, /<StepMic[\s\S]*?ensureChain=\{ensureChain\}/, 'and the route hands the microphone step the function that loads the saved sound');

  const sw = code('native/src/HearYourself.js');
  assert.match(sw, /<Toggle/, 'it is a toggle, as asked');
  assert.match(sw, /onValueChange=\{monitor\.toggle\}/);
  assert.match(sw, /monitor\.confirmLabel \?/);

  // Whether it is on is read from the phone, which can turn it off by
  // itself. A switch that remembered "on" would lie after a headset
  // was pulled out.
  const hook = code('native/src/voiceMonitor.js');
  assert.match(hook, /const polled = Boolean\(meter\?\.monitor\?\.on\)/);
  assert.match(code('native/src/audioMeter.js'), /monitor: \{ on: Boolean\(s\?\.monitor\?\.on\)/);

  // Kit Check has no controls of its own, so it loads the artist's
  // saved sound before the monitor plays, and never replaces a chain
  // with the preset because a read failed.
  const ensure = kit.slice(kit.indexOf('const ensureChain'), kit.indexOf('const ensureChain') + 500);
  assert.match(ensure, /api\('\/api\/artist\/audio'/);
  assert.match(ensure, /if \(!r\?\.ok\) return;/);
  assert.match(ensure, /applyVocalChain\(r\.data\?\.settings\)/);

  // Both screens let go of the microphone, and so the monitor, when
  // they are not the screen in front.
  assert.match(settings, /<AudioMeterProvider enabled=\{focused\}>/);
  assert.match(kit, /const micOpen = isArtist && focused && /);
  assert.match(kit, /<AudioMeterProvider enabled=\{micOpen\}>/);

  // And both can play the cued track beside it. In kit check the track
  // has its own step, and the microphone stays open across the two so a
  // monitor switched on at the microphone step is still playing there.
  assert.match(settings, /<CuedTrackBar /);
  assert.match(kit, /step\.key === 'mic' \|\| step\.key === 'track'/);
  assert.match(steps, /onPress=\{backing\.togglePlay\}/);
});

test('what is heard is the show\'s own chain, and it cannot reach the show', () => {
  const meter = code(`${K}/LoudInputMeter.kt`);
  const chain = code(`${K}/LoudVocalChain.kt`);
  const mon = code(`${K}/LoudMonitor.kt`);
  const mod = code(`${K}/LoudCameraModule.kt`);

  // The monitor's processing is LoudVocalChain itself, a second
  // instance, not a second implementation that could drift from it.
  assert.match(mod, /LoudVocalChain\(broadcast = false\)/);
  assert.match(meter, /chain\.processAudio\(1, read, monitorBytes\)/);
  // Every settings change reaches that instance too, which is what
  // makes a control audible as it moves.
  assert.match(mod, /monitorChain\?\.setConfig\(next\)/);

  // That instance must not claim the broadcast has the microphone, or
  // the capture feeding it would switch itself off.
  assert.match(chain, /if \(broadcast\) MicOwner\.stampBroadcastFrame\(\)/);

  // It is a separate output on the phone. Nothing in the path LiveKit
  // publishes from knows it exists.
  assert.ok(!/LoudMonitor|monitor\b/i.test(chain.replace(/private val broadcast[^\n]*/, '')), 'the published chain has no monitor in it');
  assert.match(mon, /AudioTrack\.WRITE_NON_BLOCKING/, 'and it never makes the capture wait');
  assert.match(mon, /PERFORMANCE_MODE_LOW_LATENCY/);

  // Refused through the speaker unless the artist says otherwise, off
  // when the earphones go, off with the capture, silent in a delay check.
  assert.match(mod, /if \(!headphones && !earphonesConfirmed\) return mapOf\("ok" to false, "reason" to "speaker"/);
  assert.match(mod, /if \(MicOwner\.broadcastHasMic\(\)\) return mapOf\("ok" to false, "reason" to "live"\)/);
  assert.match(meter, /if \(route == "speaker"\) mon\.stop\("your earphones were unplugged"\)/);
  assert.match(meter, /if \(!checking\) \{/);
  const stop = meter.slice(meter.indexOf('fun stop()'), meter.indexOf('fun meter()'));
  assert.match(stop, /it\.stop\("the microphone was closed"\)/);

  // An older app with newer screens says so instead of breaking.
  assert.match(code('native/modules/loud-camera/index.js'), /has\('setVoiceMonitor'\)/);
});

test('the sound readout says whether you are hearing yourself', () => {
  const base = { micPermission: true, output: 'wired', meter: { running: false }, track: { loaded: false } };
  const row = (d) => describeAudioDiagnostics(d).find((r) => r.key === 'hear');
  assert.equal(row(base), undefined, 'an app with no monitor has no row');
  assert.deepEqual([row({ ...base, monitor: { on: true } }).value, row({ ...base, monitor: { on: true } }).ok], ['On', true]);
  assert.equal(row({ ...base, monitor: { on: false } }).value, 'Off');
  assert.equal(row({ ...base, monitor: { on: false, stoppedBecause: 'your earphones were unplugged' } }).value, 'Off: your earphones were unplugged');
  assert.equal(row({ ...base, monitor: { on: false, error: 'x' } }).ok, false);
});
