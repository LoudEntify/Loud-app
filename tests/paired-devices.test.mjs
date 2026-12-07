// tests/paired-devices.test.mjs — the paired devices as Settings on the
// website lists them (lib/pairedDevices.js).
//
// Korey, 7 Dec 2026: the website's Settings "should be more robust and be
// able to manage connected device as well."
import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceRow, deviceRows, connectedRoles, unusedIds, devicesSummary, removeLine, whenLine, DEVICE_STATES } from '../lib/pairedDevices.js';
import { PAIRING_PRESENT_MS } from '../lib/pairingLiveness.js';

const NOW = new Date(2026, 11, 7, 20, 0, 0).getTime();
const ago = (ms) => new Date(NOW - ms).toISOString();
const MIN = 60 * 1000;
const pairing = (over = {}) => ({ id: 'p1', code: 'KX49PD', role: 'close', context: 'rehearsal', expiresAt: ago(-10 * MIN), pairedAt: ago(30 * MIN), lastSeenAt: ago(5 * 1000), live: true, ...over });

test('a camera heard from in the last two minutes is connected; the same rule the camera limit counts by', () => {
  const row = deviceRow(pairing(), NOW);
  assert.equal(row.state, 'connected');
  assert.equal(row.title, 'Close camera');
  assert.equal(row.kind, 'camera');
  assert.equal(row.line, 'Connected.');
  assert.equal(deviceRow(pairing({ lastSeenAt: ago(PAIRING_PRESENT_MS - 1000) }), NOW).state, 'connected');
  assert.equal(deviceRow(pairing({ lastSeenAt: ago(PAIRING_PRESENT_MS + 1000) }), NOW).state, 'away');
  assert.equal(deviceRow(pairing({ context: 'show' }), NOW).line, 'Connected, in a show.');
});

test('a device that paired and went quiet is "not connected", with when it was last there. The server\'s six-hour "live" does not make it connected', () => {
  const row = deviceRow(pairing({ lastSeenAt: ago(3 * 60 * MIN), live: true }), NOW);
  assert.equal(row.state, 'away');
  assert.equal(row.line, 'Not connected. Last seen today at 17:00.');
  assert.equal(deviceRow(pairing({ lastSeenAt: null, pairedAt: ago(26 * 60 * MIN) }), NOW).line, 'Not connected. Last seen yesterday at 18:00.', 'never heard from again: the moment it paired');
});

test('a code nobody has used yet is waiting, and one that ran out says so. Neither is called a device', () => {
  const waiting = deviceRow(pairing({ pairedAt: null, lastSeenAt: null }), NOW);
  assert.equal(waiting.state, 'waiting');
  assert.equal(waiting.line, 'Waiting for a device to use code KX4\u00a09PD.', 'the code is never broken across two lines');
  const expired = deviceRow(pairing({ pairedAt: null, lastSeenAt: null, expiresAt: ago(MIN) }), NOW);
  assert.equal(expired.state, 'expired');
  assert.equal(deviceRow(pairing({ pairedAt: null, expiresAt: null }), NOW).state, 'expired', 'no expiry to read is not "waiting"');
});

test('a control panel is named as one, and a row with no job (from before jobs existed) is a camera', () => {
  const panel = deviceRow(pairing({ role: 'director' }), NOW);
  assert.equal(panel.title, 'Control panel');
  assert.equal(panel.kind, 'panel');
  const old = deviceRow(pairing({ role: null }), NOW);
  assert.equal(old.title, 'Camera');
  assert.equal(old.kind, 'camera');
  assert.equal(deviceRow(null, NOW), null);
  assert.equal(deviceRow({ code: 'X' }, NOW), null, 'a row with no id cannot be removed, so it is not listed');
});

test('the list: what is there first, then what is not, then codes', () => {
  const rows = deviceRows([
    pairing({ id: 'expired', pairedAt: null, expiresAt: ago(MIN) }),
    pairing({ id: 'away', lastSeenAt: ago(60 * MIN) }),
    pairing({ id: 'waiting', pairedAt: null }),
    pairing({ id: 'on', role: 'side' }),
    null,
  ], NOW);
  assert.deepEqual(rows.map((r) => r.id), ['on', 'away', 'waiting', 'expired']);
  assert.deepEqual(rows.map((r) => r.state), DEVICE_STATES);
  assert.deepEqual(deviceRows(undefined, NOW), []);
});

test('Add camera is told only the jobs of cameras that are there now', () => {
  const rows = deviceRows([pairing({ id: 'a', role: 'close' }), pairing({ id: 'b', role: 'side', lastSeenAt: ago(60 * MIN) }), pairing({ id: 'c', role: 'director' })], NOW);
  assert.deepEqual(connectedRoles(rows), ['close'], 'a camera that left has given its job back; a control panel holds no camera job');
});

test('"Clear unused codes" never touches a device that paired', () => {
  const rows = deviceRows([pairing({ id: 'on' }), pairing({ id: 'away', lastSeenAt: ago(60 * MIN) }), pairing({ id: 'w', pairedAt: null }), pairing({ id: 'x', pairedAt: null, expiresAt: ago(MIN) })], NOW);
  assert.deepEqual(unusedIds(rows).sort(), ['w', 'x']);
});

test('one line for the Settings row; a list that could not be read is not "none"', () => {
  const on = pairing({ id: 'a' }); const away = pairing({ id: 'b', lastSeenAt: ago(60 * MIN) }); const code = pairing({ id: 'c', pairedAt: null });
  assert.equal(devicesSummary(deviceRows([], NOW)), 'None paired');
  assert.equal(devicesSummary(deviceRows([code], NOW)), 'None paired', 'a code is not a device');
  assert.equal(devicesSummary(deviceRows([on], NOW)), '1 connected');
  assert.equal(devicesSummary(deviceRows([on, { ...on, id: 'a2' }], NOW)), '2 connected');
  assert.equal(devicesSummary(deviceRows([away], NOW)), '1 paired, not connected');
  assert.equal(devicesSummary(deviceRows([away, { ...away, id: 'b2' }], NOW)), '2 paired, none connected');
  assert.equal(devicesSummary(deviceRows([on, away, code], NOW)), '1 of 2 connected');
  assert.equal(devicesSummary(null), null);
});

test('Remove says what it will do before it does it', () => {
  const [on] = deviceRows([pairing()], NOW);
  assert.match(removeLine(on), /stops sending straight away/);
  assert.match(removeLine(deviceRows([pairing({ role: 'director' })], NOW)[0]), /control panel\? It stops controlling/);
  assert.equal(removeLine(deviceRows([pairing({ lastSeenAt: ago(60 * MIN) })], NOW)[0]), 'Remove this camera? You can pair it again with a new code.');
  assert.equal(removeLine(deviceRows([pairing({ pairedAt: null })], NOW)[0]), 'Remove this code?');
  assert.equal(removeLine(null), '');
});

test('when: today, yesterday, then the date', () => {
  assert.equal(whenLine(ago(90 * MIN), NOW), 'today at 18:30');
  assert.equal(whenLine(new Date(2026, 11, 6, 9, 5).getTime(), NOW), 'yesterday at 09:05');
  assert.equal(whenLine(new Date(2026, 11, 3, 21, 10).getTime(), NOW), '3 Dec at 21:10');
  assert.equal(whenLine(null, NOW), '');
});
