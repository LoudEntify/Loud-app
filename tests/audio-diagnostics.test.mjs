// tests/audio-diagnostics.test.mjs
// ─────────────────────────────────────────────────────────────
// The sound readout in Settings → Audio. Sound on a phone fails
// silently in six places that all look like "no sound"; the readout
// exists so one screenshot says which. These tests are the six.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';

import { describeAudioDiagnostics, diagnosticsText } from '../lib/audio/diagnostics.js';

const row = (rows, key) => rows.find((r) => r.key === key);
const BASE = {
  micPermission: true,
  output: 'wired',
  broadcastHasMic: false,
  chainInstalled: false,
  chainConfigured: false,
  meter: { running: true, frames: 500, source: 'voice' },
  track: { loaded: false },
  calibration: { running: false },
};

test('1. the microphone is not allowed', () => {
  const rows = describeAudioDiagnostics({ ...BASE, micPermission: false, meter: { running: false, frames: 0 } });
  assert.deepEqual([row(rows, 'permission').value, row(rows, 'permission').ok], ['Not allowed', false]);
});

test('2. it is allowed but did not open, and says why', () => {
  const rows = describeAudioDiagnostics({ ...BASE, meter: { running: false, frames: 0, stoppedBecause: 'the microphone could not be started' } });
  assert.equal(row(rows, 'microphone').value, 'Closed: the microphone could not be started');
  assert.equal(row(rows, 'microphone').ok, false);
  // Simply not open on this screen is not a fault.
  assert.equal(row(describeAudioDiagnostics({ ...BASE, meter: { running: false } }), 'microphone').ok, null);
});

test('3. it opened and nothing is arriving: judged by the frame counter having moved', () => {
  const before = { ...BASE, meter: { running: true, frames: 500 } };
  const stuck = describeAudioDiagnostics({ ...BASE, meter: { running: true, frames: 500 } }, before);
  assert.deepEqual([row(stuck, 'microphone').value, row(stuck, 'microphone').ok], ['Open, but nothing is arriving', false]);

  const moving = describeAudioDiagnostics({ ...BASE, meter: { running: true, frames: 600, source: 'voice' } }, before);
  assert.equal(row(moving, 'microphone').ok, true);
  assert.match(row(moving, 'microphone').value, /hearing sound/);

  // Frames arriving with nothing in them: a muted microphone, or an
  // emulator with its host microphone off. Not the same as a quiet room.
  const mute = describeAudioDiagnostics({ ...BASE, meter: { running: true, frames: 600, rms: 0 } }, before);
  assert.equal(row(mute, 'microphone').ok, false);
  assert.match(row(mute, 'microphone').value, /completely silent/);
  const quietRoom = describeAudioDiagnostics({ ...BASE, meter: { running: true, frames: 600, rms: 0.001 } }, before);
  assert.equal(row(quietRoom, 'microphone').ok, true, 'room tone is a working microphone');

  // In a show the show has the microphone, and that is right.
  const live = describeAudioDiagnostics({ ...BASE, broadcastHasMic: true, meter: { running: false } });
  assert.deepEqual([row(live, 'microphone').value, row(live, 'microphone').ok], ['Your show has it', true]);
});

test('4. the track did not load', () => {
  const rows = describeAudioDiagnostics(BASE);
  assert.deepEqual([row(rows, 'track').value, row(rows, 'track').ok], ['None loaded', null]);
  assert.equal(row(rows, 'monitor'), undefined, 'and there is nothing to say about hearing it');
});

test('5. it loaded and cannot be heard', () => {
  const track = { loaded: true, sampleRate: 44100, durationSeconds: 200, positionSeconds: 12, playing: false, ended: false, monitorError: 'the audio output could not be opened' };
  const rows = describeAudioDiagnostics({ ...BASE, track });
  assert.equal(row(rows, 'track').value, 'Ready, 0:12 / 3:20, 44100 Hz');
  assert.deepEqual([row(rows, 'monitor').value, row(rows, 'monitor').ok], ['Stopped: the audio output could not be opened', false]);
});

test('6. it can be heard and is not reaching viewers', () => {
  const track = { loaded: true, sampleRate: 48000, durationSeconds: 200, positionSeconds: 30, playing: true, ended: false, reachingBroadcast: false };

  // Not live: that is simply not happening yet.
  const offAir = describeAudioDiagnostics({ ...BASE, track });
  assert.deepEqual([row(offAir, 'broadcast').value, row(offAir, 'broadcast').ok], ['Only while you are live', null]);
  assert.equal(row(offAir, 'monitor').value, 'Playing now');

  // Live, playing, and not being mixed: the one combination that is a fault.
  const fault = describeAudioDiagnostics({ ...BASE, broadcastHasMic: true, track });
  assert.deepEqual([row(fault, 'broadcast').value, row(fault, 'broadcast').ok], ['Not going out', false]);

  const good = describeAudioDiagnostics({ ...BASE, broadcastHasMic: true, track: { ...track, reachingBroadcast: true } });
  assert.deepEqual([row(good, 'broadcast').value, row(good, 'broadcast').ok], ['Going out in your show now', true]);
});

test('the headphone delay row says what is applied, and a failed check says why', () => {
  assert.equal(row(describeAudioDiagnostics(BASE, null, null), 'delay').value, 'Not measured');
  assert.equal(row(describeAudioDiagnostics(BASE, null, { ms: 86, at: 1 }), 'delay').value, '86 ms, applied to your track');
  assert.equal(row(describeAudioDiagnostics(BASE, null, { ms: 'x' }), 'delay').value, 'Not measured');

  const failed = describeAudioDiagnostics({ ...BASE, calibration: { running: false, error: 'the audio output could not be opened' } });
  assert.match(row(failed, 'check').value, /Could not play its clicks/);
});

test('where sound leaves, the chain, and a phone with no readout at all', () => {
  assert.equal(row(describeAudioDiagnostics({ ...BASE, output: 'speaker' }), 'output').value, "This phone's speaker");
  assert.equal(row(describeAudioDiagnostics({ ...BASE, output: 'bluetooth' }), 'output').value, 'Bluetooth earphones');
  assert.equal(row(describeAudioDiagnostics({ ...BASE, output: 'zzz' }), 'output').value, 'Unknown');
  assert.equal(row(describeAudioDiagnostics(BASE), 'chain').value, 'Goes in when your show starts');
  assert.equal(row(describeAudioDiagnostics({ ...BASE, chainInstalled: true, chainConfigured: true }), 'chain').value, 'Set');

  const none = describeAudioDiagnostics({ available: false });
  assert.equal(none.length, 1);
  assert.equal(describeAudioDiagnostics(null).length, 1);

  const text = diagnosticsText(describeAudioDiagnostics(BASE));
  assert.match(text, /^Microphone permission: Allowed\n/);
  assert.equal(diagnosticsText(null), '');
});
