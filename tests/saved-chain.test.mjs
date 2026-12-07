// tests/saved-chain.test.mjs — the website reads the vocal settings the
// phone saves (lib/audio/savedChain.js).
//
// Korey, 7 Dec 2026: "Every thing should be functioning properly and in
// sync with the mobile app and the staging data base."
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tuneNewChain, readSavedChain, writeSavedChain, knobValues, chainLine } from '../lib/audio/savedChain.js';
import { PRESET, normaliseChain } from '../lib/audio/chain.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const MINE = normaliseChain({ ...PRESET, inputDb: 3, reverbMix: 0.2, effectsOn: true });

function fakeHost(start = {}) {
  const host = { nodes: { id: 1 }, chain: null, ...start };
  const applied = [];
  return { host, applied, getHost: () => host, setHostChain: (c) => { host.chain = c; }, apply: (nodes, s) => applied.push([nodes, s]) };
}

test('a newly built chain is tuned to what the artist saved', async () => {
  const h = fakeHost();
  const out = await tuneNewChain({ accessToken: 't', ...h, read: async () => ({ settings: MINE, saved: true }) });
  assert.deepEqual(out, MINE);
  assert.deepEqual(h.applied, [[h.host.nodes, MINE]]);
  assert.deepEqual(h.host.chain, MINE, 'and the host knows, so the desk shows the same numbers');
});

test('an artist who has saved nothing gets the chain exactly as before', async () => {
  const h = fakeHost();
  assert.equal(await tuneNewChain({ accessToken: 't', ...h, read: async () => ({ settings: normaliseChain(null), saved: false }) }), null);
  assert.deepEqual(h.applied, []);
  assert.equal(h.host.chain, null);
});

test('a chain that has already been tuned is left alone: Kit Check\'s sound goes into the show as it was left', async () => {
  const h = fakeHost({ chain: MINE });
  let asked = 0;
  assert.equal(await tuneNewChain({ accessToken: 't', ...h, read: async () => { asked += 1; return { settings: PRESET, saved: true }; } }), null);
  assert.equal(asked, 0, 'the settings are not even read');
  assert.deepEqual(h.applied, []);
});

test('a different microphone: the settings in force come across, without a read', async () => {
  const h = fakeHost();
  let asked = 0;
  const out = await tuneNewChain({ accessToken: 't', carry: MINE, ...h, read: async () => { asked += 1; return null; } });
  assert.deepEqual(out, MINE);
  assert.equal(asked, 0);
});

test('nothing here can stop a show: a failed read, a chain that went while reading, a tune that throws', async () => {
  const failed = fakeHost();
  assert.equal(await tuneNewChain({ accessToken: 't', ...failed, read: async () => null }), null);
  const gone = fakeHost();
  assert.equal(await tuneNewChain({ accessToken: 't', ...gone, read: async () => { gone.host.nodes = { id: 2 }; return { settings: MINE, saved: true }; } }), null, 'a different chain is not tuned with a stale answer');
  assert.deepEqual(gone.applied, []);
  const raced = fakeHost();
  assert.equal(await tuneNewChain({ accessToken: 't', ...raced, read: async () => { raced.host.chain = PRESET; return { settings: MINE, saved: true }; } }), null, 'a knob moved while we read wins');
  const throws = fakeHost();
  assert.equal(await tuneNewChain({ accessToken: 't', ...throws, apply: () => { throw new Error('node closed'); }, read: async () => ({ settings: MINE, saved: true }) }), null);
  assert.equal(throws.host.chain, null);
  assert.equal(await tuneNewChain({ accessToken: 't', getHost: () => ({ nodes: null }) }), null, 'no chain, nothing to do');
});

test('reading and writing go through the route the phone uses, and a bad answer is "could not read", never a guess', async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push([url, init]); return { ok: true, json: async () => ({ settings: { inputDb: 99, effectsOn: true }, saved: true }) }; };
  const got = await readSavedChain({ accessToken: 'tok', fetchImpl: ok });
  assert.equal(calls[0][0], '/api/artist/audio');
  assert.equal(calls[0][1].headers.authorization, 'Bearer tok');
  assert.equal(got.settings.inputDb, 12, 'clamped to the range the control has');
  assert.equal(got.saved, true);
  assert.equal(await readSavedChain({ accessToken: 'tok', fetchImpl: async () => ({ ok: false }) }), null);
  assert.equal(await readSavedChain({ accessToken: 'tok', fetchImpl: async () => { throw new Error('offline'); } }), null);
  assert.equal(await readSavedChain({ accessToken: null, fetchImpl: ok }), null);
  const put = await writeSavedChain({ accessToken: 'tok', settings: MINE, fetchImpl: ok });
  assert.equal(calls.at(-1)[1].method, 'PUT');
  assert.deepEqual(JSON.parse(calls.at(-1)[1].body).settings, MINE);
  assert.equal(put.ok, true);
  assert.deepEqual(await writeSavedChain({ accessToken: 'tok', settings: MINE, fetchImpl: async () => ({ ok: false }) }), { ok: false });
});

test('the desk\'s knobs are the seven numbers, and the settings row says what is set', () => {
  assert.deepEqual(Object.keys(knobValues(MINE)), ['inputDb', 'highpass', 'threshold', 'ratio', 'gainDb', 'reverbMix', 'outputDb']);
  assert.equal(knobValues(MINE).effectsOn, undefined);
  assert.equal(chainLine(null), '');
  assert.equal(chainLine({ saved: false, settings: normaliseChain(null) }), 'Preset');
  assert.equal(chainLine({ saved: true, settings: normaliseChain(null) }), 'Preset');
  assert.equal(chainLine({ saved: true, settings: MINE }), 'Your settings, effects on');
  assert.equal(chainLine({ saved: true, settings: { ...MINE, effectsOn: false } }), 'Your settings, effects off');
});

test('the chain is tuned in one place, with every control and never the monitor', () => {
  const src = read('lib/audioProcessing.js');
  const fn = src.slice(src.indexOf('export function applyChainSettings'), src.indexOf('export function stopPilotAudioTrack'));
  for (const call of ['tuneInputGainDb(nodes, s.inputDb)', 'tuneHighpass(nodes, s.highpass)', 'tuneCompressor(nodes, { threshold: s.threshold, ratio: s.ratio })', 'tuneMakeupGainDb(nodes, s.gainDb)', 'tuneReverbMix(nodes, s.reverbMix)', 'tuneOutputGainDb(nodes, s.outputDb)', 'tuneEffectsBypass(nodes, s.effectsOn)']) assert.ok(fn.includes(call), call);
  assert.match(fn, /normaliseChain\(settings\)/);
  assert.doesNotMatch(fn, /tuneMonitorEnabled/, '"hear yourself" starts off every session, whatever was saved');
});

test('the host holds the settings in force, forgets them with the chain, and a new graph starts untuned', () => {
  const host = read('lib/audioHost.js');
  assert.match(host, /chain: null,/);
  assert.match(host, /export function setHostChain\(chain\)/);
  const release = host.slice(host.indexOf('export function releaseAudioHost'), host.indexOf('export function setHostChain'));
  assert.match(release, /host\.chain = null;/);
  const adopt = host.slice(host.indexOf('export function adoptAudioGraph'), host.indexOf('export function setBackingPlayer'));
  assert.match(adopt, /host\.chain = null;/);
});

test('both places the website builds a chain tune it: Kit Check and the show', () => {
  const kit = read('components/artist/KitCheckScreen.jsx');
  const show = read('lib/artistPublish.js');
  for (const [name, src] of [['Kit Check', kit], ['the show', show]]) assert.match(src, /tuneNewChain\(\{/, `${name} tunes the chain it builds`);
  assert.match(kit, /carry = getAudioHost\(\)\.chain;[^\n]*releaseAudioHost/, 'Kit Check carries the settings across a microphone change');
  assert.match(show, /if \(made\) tuneNewChain\(/, 'the show tunes only a chain it built itself, and does not wait for it');
  assert.doesNotMatch(show, /await tuneNewChain\(/, 'publishing never waits on the settings');
});

test('the sound desk starts from the settings in force and records every change', () => {
  const desk = read('components/AudioDeckPanel.jsx');
  assert.match(desk, /getAudioHost\(\)\.chain/);
  assert.match(desk, /setHostChain\(/);
  assert.match(desk, /subscribeAudioHost\(/, 'settings that arrive after the desk opened still reach its knobs');
});
