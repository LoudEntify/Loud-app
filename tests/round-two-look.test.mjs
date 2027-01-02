// Korey, 2 Jan 2027: rows of buttons scroll and are not cut, words fit,
// replays swipe, the sea is behind the pages, the system panel tucks away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { reelOrder } from '../lib/reel.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

test('every screen takes its words from the fitted Text', () => {
  const root = new URL('../native/', import.meta.url).pathname;
  for (const f of [...walk(join(root, 'app')), ...walk(join(root, 'src'))]) {
    if (!f.endsWith('.js') || f.endsWith('src/ui/Text.js')) continue;
    const from = readFileSync(f, 'utf8').match(/import \{[^}]*\} from 'react-native';/g) || [];
    for (const line of from) assert.doesNotMatch(line, /\b(Text|TextInput)\b/, f);
  }
});

test('your own private replays are in your reel, and nobody else’s', () => {
  const asked = { id: '1', artist_id: 'me', visibility: 'private' };
  const others = [
    { id: '2', artist_id: 'me', visibility: 'private', recorded_at: '2027-01-01' },
    { id: '3', artist_id: 'them', visibility: 'private', recorded_at: '2027-01-01' },
    { id: '4', artist_id: 'them', visibility: 'public', recorded_at: '2027-01-01' },
  ];
  assert.deepEqual(reelOrder(asked, others, 'me').map((r) => r.id), ['1', '2', '4']);
  assert.deepEqual(reelOrder(asked, others).map((r) => r.id), ['1', '4']);
});

test('the system panel is see-through from launch and the sea is behind, not over', () => {
  const app = JSON.parse(read('native/app.json')).expo;
  const bar = app.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-navigation-bar');
  assert.equal(bar[1].enforceContrast, false);
  const surface = read('native/src/ui/Surface.js');
  assert.ok(surface.indexOf('<SeaLife') < surface.indexOf('<SurfaceDark.Provider value={dark}>{children}'), 'drawn before what the screen holds');
  assert.match(read('native/src/ui/SeaLife.js'), /pointerEvents="none"/);
  assert.doesNotMatch(read('native/src/ui/Float.js'), /rotate:/);
});
