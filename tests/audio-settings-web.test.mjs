// tests/audio-settings-web.test.mjs — Settings, Audio on the website.
//
// The same controls, the same words and the same saved record as the
// phone's Settings, Audio, so a sound set on one is the sound on the
// other (Korey, 7 Dec 2026: "in sync with the mobile app and the staging
// data base").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHAIN_GROUPS, readOut } from '../lib/audio/chainGroups.js';
import { CONTROL_KEYS } from '../lib/audio/chain.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const phone = read('native/app/settings/audio.js');
const screen = read('components/settings/AudioSettingsScreen.jsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('the groups and their sentences are the phone\'s, word for word', () => {
  for (const g of CHAIN_GROUPS) {
    assert.ok(phone.includes(`title: '${g.title}', note: '${g.note}', of: [${g.of.map((k) => `'${k}'`).join(', ')}]`), `the phone's "${g.title}" group`);
  }
  assert.deepEqual(CHAIN_GROUPS.flatMap((g) => g.of), CONTROL_KEYS, 'every control is in a group, once, in the chain\'s order');
});

test('a value reads as the phone prints it', () => {
  assert.equal(readOut('inputDb', 3), '3.0 dB');
  assert.equal(readOut('highpass', 80), '80 Hz');
  assert.equal(readOut('ratio', 3), '3.0:1');
  assert.equal(readOut('reverbMix', 0.12), '12%');
  assert.equal(readOut('threshold', -24), '-24 dB');
  assert.equal(readOut('nothing', 5), '5');
  assert.match(phone, /if \(key === 'reverbMix'\) return `\$\{Math\.round\(value \* 100\)\}%`;/);
});

test('the words on the screen are the phone\'s where they say the same thing', () => {
  for (const line of ['Your vocal chain', 'Your voice goes out with the settings below on it.', 'Your voice goes out as the microphone hears it.', 'Using the tested preset.', 'Tuned by you.', 'Back to the preset']) {
    assert.ok(phone.includes(line), `the phone says "${line}"`);
    assert.ok(screen.includes(line), `the website says "${line}"`);
  }
});

test('it reads and saves through the one record, and a dragged slider is one save', () => {
  assert.match(screen, /readSavedChain\(\{ accessToken \}\)/);
  assert.match(screen, /writeSavedChain\(\{ accessToken, settings: latest\.current \}\)/);
  assert.match(screen, /setTimeout\(push, SAVE_AFTER_MS\)/);
  assert.match(screen, /normaliseChain\(fn\(/, 'every change is clamped to what a control can hold before it is shown or saved');
});

test('Listen is the show\'s own chain on the chosen microphone, never on without being asked, and closed on leaving', () => {
  assert.match(screen, /ensureAudioGraph\(\(\) => createPilotAudioTrack\(\{ deviceId: readChoice\(window\.localStorage\)\.micId \|\| null \}\)\)/);
  assert.match(screen, /applyChainSettings\(host\.nodes, latest\.current\)/);
  assert.match(screen, /useEffect\(\(\) => \(\) => \{ cancelAnimationFrame\(raf\.current\); releaseAudioHost\('left audio settings'\); \}, \[\]\)/);
  assert.doesNotMatch(screen, /useEffect\(\(\) => \{[^}]*listen\(\)/, 'the microphone is not opened by opening the page');
  assert.match(screen, /Wear earphones first/);
});

test('every control can be set by a slider or by its step, with a keyboard or a finger', () => {
  assert.match(screen, /type="range" min=\{c\.min\} max=\{c\.max\} step=\{c\.step\}/);
  assert.match(screen, /aria-label=\{`\$\{c\.label\} down`\}/);
  assert.match(screen, /aria-label=\{`\$\{c\.label\} up`\}/);
  assert.match(read('app/viewer.css'), /\.v-live \.v-audio-control input\[type="range"\] \{[^}]*height: 44px/);
});
