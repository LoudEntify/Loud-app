// tests/settings-menu.test.mjs — Settings on the website: what the hub
// lists, for whom, and that every row goes somewhere real.
//
// Korey, 7 Dec 2026: "There should also be a settings navigation and
// button just like we have on the app, only that the web apps should be
// more robust and be able to manage connected device as well."
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { SETTINGS_SECTIONS, settingsSections, settingsPaths, rowValue } from '../lib/settingsMenu.js';
import { sidebarKeyFor } from '../lib/appFrame.js';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');

test('the same three groups as the phone, in the same order', () => {
  const phone = read('native/app/settings/index.js');
  for (const s of SETTINGS_SECTIONS) assert.ok(phone.includes(`title="${s.title}"`), `the phone's Settings has "${s.title}"`);
  assert.deepEqual(SETTINGS_SECTIONS.map((s) => s.title), ['Your stage', 'Account, money and safety', 'Help and legal']);
});

test('an artist sees their stage; a viewer does not, because those routes refuse a viewer', () => {
  assert.deepEqual(settingsSections({ artist: true }).map((s) => s.key), ['stage', 'account', 'help']);
  assert.deepEqual(settingsSections({ artist: false }).map((s) => s.key), ['account', 'help']);
  assert.deepEqual(settingsSections().map((s) => s.key), ['account', 'help'], 'not known to be an artist is not an artist');
  const wallet = (artist) => settingsSections({ artist }).find((s) => s.key === 'account').rows.find((r) => r.key === 'wallet').title;
  assert.equal(wallet(true), 'Wallet and payouts');
  assert.equal(wallet(false), 'Wallet');
});

test('Devices is the first thing on an artist\'s stage', () => {
  const stage = settingsSections({ artist: true })[0];
  assert.equal(stage.rows[0].key, 'devices');
  assert.equal(stage.rows[0].href, '/settings/devices');
});

test('every row goes to a page that exists', () => {
  for (const path of settingsPaths()) {
    const dir = `app${path}`;
    assert.ok(existsSync(at(`${dir}/page.js`)) || existsSync(at(`${dir}/page.jsx`)), `${path} has no page`);
  }
  const keys = SETTINGS_SECTIONS.flatMap((s) => s.rows.map((r) => r.key));
  assert.equal(new Set(keys).size, keys.length, 'no row twice');
});

test('a row that names a part of the account page names a part that page has', () => {
  const account = read('components/AccountSettings.jsx');
  for (const s of SETTINGS_SECTIONS) for (const r of s.rows) {
    const [path, part] = r.href.split('#');
    if (!part) continue;
    assert.equal(path, '/settings/account');
    assert.ok(account.includes(`id="${part}"`), `the account page has no part called "${part}"`);
  }
  assert.match(account, /scrollIntoView/, 'and goes there itself, since those parts are drawn after the account is read');
});

test('the value on the right is what was read, and blank when it was not', () => {
  assert.equal(rowValue('devices', { devices: '2 connected' }), '2 connected');
  assert.equal(rowValue('devices', { devices: null }), '');
  assert.equal(rowValue('direction', { autoDirector: true }), 'Auto');
  assert.equal(rowValue('direction', { autoDirector: false }), 'Manual cuts only');
  assert.equal(rowValue('direction', {}), '', 'not read is not "Manual"');
  assert.equal(rowValue('audio', { audio: 'Preset' }), 'Preset');
  assert.equal(rowValue('audio', {}), '');
  assert.equal(rowValue('account', { devices: 'x' }), '');
});

test('Settings is in the navigation, and lit on every settings page', () => {
  const sidebar = read('components/Sidebar.jsx');
  assert.match(sidebar, /key: 'settings', label: 'SETTINGS', href: '\/settings'/);
  for (const p of ['/settings', '/settings/devices', '/settings/audio', '/settings/direction', '/settings/account']) assert.equal(sidebarKeyFor(p), 'settings', p);
  assert.match(read('app/settings/account/page.js'), /<PageShell active="settings">/);
});

test('the pages: the hub and Devices in the app\'s frame; YouTube\'s return is passed on to the account page', () => {
  const hub = read('app/settings/page.js');
  assert.match(hub, /<ViewerShell><SettingsHubScreen \/><\/ViewerShell>/);
  assert.match(hub, /redirect\(`\/settings\/account\?youtube=\$\{yt\}`\)/);
  assert.match(read('app/settings/devices/page.js'), /<ViewerShell><DevicesSettingsScreen \/><\/ViewerShell>/);
  assert.match(read('lib/youtube/oauth.js'), /settings: '\/settings'/, 'where YouTube sends an artist back to');
});

test('Devices: this computer\'s camera, sound card and speakers, and every paired device with Add and Remove', () => {
  const s = read('components/settings/DevicesSettingsScreen.jsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const id of ['devices-camera', 'devices-mic', 'devices-output']) assert.ok(s.includes(`'${id}'`), id);
  assert.match(s, /writeChoice\(window\.localStorage/, 'the choice Kit Check and a show read');
  assert.match(s, /action: 'list'/); assert.match(s, /action: 'revoke'/); assert.match(s, /<AddCamera/);
  assert.match(s, /document\.visibilityState === 'visible'/, 'the list is not read while the tab is in the background');
  assert.doesNotMatch(s, /useEffect\(\(\) => \{[^}]*startTest\(/, 'the camera is never turned on without being asked');
  assert.match(s, /setConfirm\(row\.id\)/, 'Remove asks before it removes');
});

test('the screens that say "Edit profile" open the account form, not the hub', () => {
  for (const f of ['components/viewer/FanProfileScreen.jsx', 'components/artist/OwnerProfileScreen.jsx']) assert.match(read(f), /href="\/settings\/account">Edit profile/);
});
