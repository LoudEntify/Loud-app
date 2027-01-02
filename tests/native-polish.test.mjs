// Korey's app changes of 1 Jan 2027: curved square buttons that glow and
// float, porcelain settings, coloured chat with no bubbles, replays as a
// reel inside the app, and editing your own profile on the phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DARK_NAMES, LIGHT_NAMES, nameColour } from '../native/src/chat/colours.js';
import { reelOrder } from '../lib/reel.js';
import { color } from '../lib/design/tokens.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('every chat name colour can be read on its background', () => {
  for (const c of DARK_NAMES) assert.ok(contrast(c, color.ink) >= 4.5, `${c} on ink`);
  for (const c of LIGHT_NAMES) assert.ok(contrast(c, color.porcelain) >= 4.5, `${c} on porcelain`);
  assert.equal(nameColour('Ada'), nameColour('Ada'), 'one person keeps one colour');
  assert.ok(new Set(['Ada', 'Bo', 'Chi', 'Dee', 'Efe', 'Femi', 'Gus', 'Hal'].map((n) => nameColour(n))).size > 3);
});

test('chat has no bubbles and only the name is bold', () => {
  const line = read('native/src/chat/ChatLine.js');
  assert.doesNotMatch(line, /backgroundColor/);
  assert.match(line, /fontFamily: face\.regular, fontWeight: '400'/);
  assert.match(line, /face\.bold[^>]*nameColour/);
  for (const f of ['native/app/show/[id].js', 'native/app/artist/console/[id].js']) assert.match(read(f), /<ChatLine /);
});

test('a replay plays in the app, never in a browser', () => {
  const src = read('native/app/recording/[id].js');
  assert.doesNotMatch(src, /Linking/);
  assert.match(src, /LoopVideo/);
  assert.match(read('native/src/player/LoopVideo.js'), /expo-video/);
  assert.match(src, /pagingEnabled/);
  assert.match(src, /url\?purpose=play/);
});

test('the reel starts with what was asked for, then that artist, and never adds a private replay', () => {
  const asked = { id: 'a', artist_id: 'x', visibility: 'private' };
  const out = reelOrder(asked, [
    { id: 'b', artist_id: 'y', visibility: 'public', recorded_at: '2026-12-30' },
    { id: 'c', artist_id: 'x', visibility: 'public', recorded_at: '2026-12-01' },
    { id: 'd', artist_id: 'x', visibility: 'private', recorded_at: '2026-12-31' },
    { id: 'a', artist_id: 'x', visibility: 'public' },
  ]);
  assert.deepEqual(out.map((r) => r.id), ['a', 'c', 'b']);
});

test('a person can change their own picture and name on the phone', () => {
  const screen = read('native/app/edit-profile.js');
  assert.match(screen, /avatar_url: up\.url/);
  assert.match(screen, /display_name: name/);
  assert.match(read('native/src/avatarUpload.js'), /from\('avatars'\)/);
  assert.match(read('native/app/(tabs)/profile.js'), /\/edit-profile/);
  assert.match(read('native/src/ui/Avatar.js'), />LIVE</);
});

test('buttons glow instead of filling, and settings are full porcelain', () => {
  const b = read('native/src/ui/Button.js');
  assert.match(b, /\.\.\.glow\(/);
  assert.doesNotMatch(b, /LinearGradient colors=\{k\./);
  assert.match(read('native/src/ui/Float.js'), /backgroundColor: 'transparent'/);
  for (const f of fs.readdirSync(new URL('../native/app/settings', import.meta.url))) {
    assert.doesNotMatch(read(`native/app/settings/${f}`), /<Screen>/, `${f} is not porcelain`);
  }
});
