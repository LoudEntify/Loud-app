// tests/device-choice.test.mjs — which camera, microphone and speakers
// this browser uses, and the setups saved on it (lib/deviceChoice.js).
//
// Korey, 7 Dec 2026: "ability to choose sound card and camera from web
// browser." These are the rules Kit Check, the show and Settings all
// read the choice by.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_CHOICE_KEY, normaliseChoice, readChoice, writeChoice, groupDevices, deviceLabel, pickDevice, deviceConstraint, choiceLine, canChooseOutput,
  normaliseWebSetup, normaliseWebSetups, addWebSetup, removeWebSetup, webSetupName, describeWebSetup, WEB_SETUPS_MAX,
} from '../lib/deviceChoice.js';

const fakeStorage = (seed = {}) => { const m = new Map(Object.entries(seed)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), dump: () => Object.fromEntries(m) }; };
const LIST = [
  { kind: 'videoinput', deviceId: 'cam-a', label: 'FaceTime HD Camera' },
  { kind: 'videoinput', deviceId: 'cam-b', label: 'Logitech BRIO (046d:085e)' },
  { kind: 'audioinput', deviceId: 'default', label: 'Default - MacBook Microphone' },
  { kind: 'audioinput', deviceId: 'communications', label: 'Communications - MacBook Microphone' },
  { kind: 'audioinput', deviceId: 'mic-a', label: 'MacBook Microphone' },
  { kind: 'audioinput', deviceId: 'mic-b', label: 'Scarlett 2i2 USB (1235:8210)' },
  { kind: 'audiooutput', deviceId: 'out-a', label: '' },
];

test('a choice is three ids or nulls, whatever was stored', () => {
  assert.deepEqual(normaliseChoice(null), { cameraId: null, micId: null, outputId: null });
  assert.deepEqual(normaliseChoice({ cameraId: 'cam-b', micId: 7, outputId: '', extra: 'x' }), { cameraId: 'cam-b', micId: null, outputId: null });
  assert.equal(normaliseChoice({ micId: 'x'.repeat(300) }).micId, null, 'an id that long is not an id');
});

test('reading and writing: a change is merged, a broken store is an empty choice, a refusing store is not an error', () => {
  const s = fakeStorage();
  assert.deepEqual(readChoice(s), { cameraId: null, micId: null, outputId: null });
  assert.deepEqual(writeChoice(s, { micId: 'mic-b' }), { cameraId: null, micId: 'mic-b', outputId: null });
  assert.deepEqual(writeChoice(s, { cameraId: 'cam-b' }), { cameraId: 'cam-b', micId: 'mic-b', outputId: null });
  assert.deepEqual(JSON.parse(s.dump()[DEVICE_CHOICE_KEY]), { cameraId: 'cam-b', micId: 'mic-b', outputId: null });
  assert.deepEqual(writeChoice(s, { micId: null }).micId, null, 'a choice can be cleared');
  assert.deepEqual(readChoice(fakeStorage({ [DEVICE_CHOICE_KEY]: '{not json' })), { cameraId: null, micId: null, outputId: null });
  const refusing = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } };
  assert.deepEqual(writeChoice(refusing, { micId: 'mic-b' }), { cameraId: null, micId: 'mic-b', outputId: null }, 'the choice still stands for this visit');
  assert.deepEqual(readChoice(null), { cameraId: null, micId: null, outputId: null }, 'no storage at all (the server)');
});

test('the browser\'s list is sorted into three kinds, without its aliases', () => {
  const g = groupDevices(LIST);
  assert.deepEqual(g.cameras.map((d) => d.deviceId), ['cam-a', 'cam-b']);
  assert.deepEqual(g.mics.map((d) => d.deviceId), ['mic-a', 'mic-b'], '"default" and "communications" name a real device a second time');
  assert.deepEqual(g.outputs.map((d) => d.deviceId), ['out-a']);
  assert.deepEqual(groupDevices(undefined), { cameras: [], mics: [], outputs: [] });
});

test('a device is named as a person would name it', () => {
  assert.equal(deviceLabel(LIST[1]), 'Logitech BRIO', 'the hardware id in brackets is dropped');
  assert.equal(deviceLabel(LIST[5]), 'Scarlett 2i2 USB');
  assert.equal(deviceLabel(LIST[6], 0), 'Speakers 1', 'no name until a permission is given');
  assert.equal(deviceLabel({ kind: 'audioinput', label: '' }, 2), 'Microphone 3');
});

test('the device used is the one chosen if it is plugged in, and the screen is told when it is not', () => {
  const { mics } = groupDevices(LIST);
  assert.deepEqual(pickDevice(mics, 'mic-b'), { device: mics[1], missing: false });
  assert.deepEqual(pickDevice(mics, null), { device: mics[0], missing: false }, 'no choice: the first');
  assert.deepEqual(pickDevice(mics, 'unplugged'), { device: mics[0], missing: true }, 'the first is used, and it is said');
  assert.deepEqual(pickDevice([], 'mic-b'), { device: null, missing: false }, 'nothing listed yet is not "unplugged"');
});

test('the browser is asked for exactly the chosen device, or for anything when none is chosen', () => {
  assert.deepEqual(deviceConstraint('mic-b'), { deviceId: { exact: 'mic-b' } });
  assert.deepEqual(deviceConstraint(null), {});
});

test('one line for a settings row', () => {
  const { mics, cameras } = groupDevices(LIST);
  assert.equal(choiceLine(mics, 'mic-b', 'audioinput'), 'Scarlett 2i2 USB');
  assert.equal(choiceLine(mics, null, 'audioinput'), "MacBook Microphone (the browser's first)");
  assert.equal(choiceLine(cameras, 'gone', 'videoinput'), 'Your chosen camera is not plugged in');
  assert.equal(choiceLine([], null, 'videoinput'), 'No camera found');
});

test('choosing where sound plays is offered only where the browser can do it', () => {
  assert.equal(canChooseOutput({ setSinkId() {} }), true);
  assert.equal(canChooseOutput({}), false);
  assert.equal(canChooseOutput(null), false);
});

test('a setup saved on this browser: checked as if a stranger wrote it, newest first, capped', () => {
  const good = { id: 'a', name: 'Saved 7 Dec, 19:40', savedAt: 1000, cameraId: 'cam-b', micId: 'mic-b', outputId: null, cameraLabel: 'Logitech BRIO', micLabel: 'Scarlett 2i2 USB', earphones: 'wired', junk: 1 };
  assert.deepEqual(normaliseWebSetup(good), { id: 'a', name: 'Saved 7 Dec, 19:40', savedAt: 1000, cameraId: 'cam-b', micId: 'mic-b', outputId: null, cameraLabel: 'Logitech BRIO', micLabel: 'Scarlett 2i2 USB', outputLabel: null, earphones: 'wired' });
  assert.equal(normaliseWebSetup({ ...good, id: '' }), null);
  assert.equal(normaliseWebSetup({ ...good, savedAt: 'yesterday' }), null);
  assert.equal(normaliseWebSetup({ ...good, earphones: 'speakers' }).earphones, null);
  const many = Array.from({ length: 15 }, (_, i) => ({ ...good, id: `s${i}`, savedAt: i }));
  const list = normaliseWebSetups([...many, { nope: true }, many[3]]);
  assert.equal(list.length, WEB_SETUPS_MAX);
  assert.equal(list[0].id, 's14', 'newest first');
  assert.equal(new Set(list.map((s) => s.id)).size, list.length, 'no setup twice');
  assert.deepEqual(addWebSetup([good], { ...good, id: 'b', savedAt: 2000 }).map((s) => s.id), ['b', 'a']);
  assert.deepEqual(removeWebSetup([good, { ...good, id: 'b' }], 'a').map((s) => s.id), ['b']);
});

test('a setup\'s default name and its one line', () => {
  assert.equal(webSetupName(new Date(2026, 11, 7, 19, 5).getTime()), 'Saved 7 Dec, 19:05');
  assert.equal(describeWebSetup({ id: 'a', name: 'n', savedAt: 1, cameraLabel: 'Logitech BRIO', micLabel: 'Scarlett 2i2 USB', earphones: 'bluetooth' }), 'Camera: Logitech BRIO · Microphone: Scarlett 2i2 USB · Bluetooth earphones');
  assert.equal(describeWebSetup({ id: 'a', name: 'n', savedAt: 1 }), "Camera: the browser's first · Microphone: the browser's first");
  assert.equal(describeWebSetup(null), '');
});
