// The faults from the second run on a real phone (1 Dec, evening):
// End show "did not work", and Add camera refused with six cameras
// nobody could see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isLivePairing, isPresentPairing, PAIRING_PRESENT_MS, PAIRING_LIVENESS_MS } from '../lib/pairingLiveness.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const at = (s) => `2026-12-01T${s}Z`;

// The rows staging held from that day for Korey's account when he
// pressed Add camera at 19:47 and was told he had six cameras: four
// cameras from the afternoon's tests, and a code nobody ever used. The
// times are the real ones. The expiry is what going into the 16:46 show
// would have pushed it to (it pushed every row out by six hours, used
// or not); older unused codes revived the same way made up the six.
const HIS_ROWS = [
  { role: 'wide', used_at: null, last_seen_at: null, expires_at: at('22:46:00'), revoked_at: null },
  { role: 'close', used_at: at('13:01:10'), last_seen_at: at('13:05:27'), expires_at: at('22:46:00'), revoked_at: null },
  { role: 'close', used_at: at('15:52:23'), last_seen_at: at('15:59:48'), expires_at: at('22:46:00'), revoked_at: null },
  { role: 'close', used_at: at('15:59:58'), last_seen_at: at('16:00:06'), expires_at: at('22:46:00'), revoked_at: null },
  { role: 'close', used_at: at('16:00:20'), last_seen_at: at('16:02:37'), expires_at: at('22:46:00'), revoked_at: null },
];
const NOW = Date.parse(at('19:47:00'));

test('cameras from hours ago, and codes nobody used, do not count toward the limit', () => {
  // The old rule called four of these five "live".
  assert.equal(HIS_ROWS.filter((r) => isLivePairing(r, NOW)).length, 4);
  // What is THERE: none of them. Which is what kit check showed him.
  assert.equal(HIS_ROWS.filter((r) => isPresentPairing(r, NOW)).length, 0);
});

test('a camera is there if it has been heard from in the last two minutes', () => {
  const row = (seenSecondsAgo, extra = {}) => ({ used_at: at('19:00:00'), last_seen_at: new Date(NOW - seenSecondsAgo * 1000).toISOString(), revoked_at: null, ...extra });
  assert.equal(PAIRING_PRESENT_MS, 2 * 60 * 1000);
  assert.equal(isPresentPairing(row(4), NOW), true, 'a camera asks every four seconds');
  assert.equal(isPresentPairing(row(119), NOW), true, 'a slow moment is forgiven');
  assert.equal(isPresentPairing(row(121), NOW), false, 'two minutes of silence is a phone that was closed');
  assert.equal(isPresentPairing(row(4, { revoked_at: at('19:46:00') }), NOW), false, 'a removed camera is not there');
  assert.equal(isPresentPairing({ used_at: null, expires_at: at('19:55:00'), revoked_at: null }, NOW), false, 'a code nobody has used is not a camera');
  // Just redeemed, not yet polled: the redemption itself is the evidence.
  assert.equal(isPresentPairing({ used_at: new Date(NOW - 5000).toISOString(), last_seen_at: null, revoked_at: null }, NOW), true);
  assert.equal(isPresentPairing(null, NOW), false);
  // The generous rule is unchanged, for bringing cameras along into a show.
  assert.equal(PAIRING_LIVENESS_MS, 6 * 60 * 60 * 1000);
  assert.equal(isLivePairing(row(3600), NOW), true);
});

test('the server counts what is there, replaces an unused code for the same camera, and never revives a dead code', () => {
  const route = read('app/api/camfeed/pair/route.js');
  assert.match(route, /const liveCount = \(existing \|\| \[\]\)\.filter\(\(p\) => isPresentPairing\(p\)\)\.length;/);
  assert.match(route, /p\.role === role && isPresentPairing\(p\)/);
  // An unused code for the same camera is replaced, scoped to the caller.
  const replace = route.slice(route.indexOf('ONE UNUSED CODE PER CAMERA'), route.indexOf('const { data: existing }'));
  assert.match(replace, /\.update\(\{ revoked_at: new Date\(\)\.toISOString\(\) \}\)/);
  for (const clause of [".eq('created_by', userId)", ".eq('role', role)", ".eq('slot', slot)", ".is('used_at', null)", ".is('revoked_at', null)"]) {
    assert.ok(replace.includes(clause), `the replacement is limited by ${clause}`);
  }
  // Joining a show extends only a code that was redeemed.
  assert.match(route, /\.\.\.\(p\.used_at \? \{ expires_at: new Date\(Date\.now\(\) \+ 6 \* 60 \* 60 \* 1000\)\.toISOString\(\) \} : \{\}\)/);
});

test('signing out is for this device, unless the person asks for every device', () => {
  assert.match(read('native/app/menu.js'), /auth\.signOut\(\{ scope: 'local' \}\)/);
  assert.match(read('lib/supabaseAuth.js'), /supabase\.auth\.signOut\(\{ scope: 'local' \}\)/);
  // No sign-out anywhere is left to the library's default, which is every device.
  for (const p of ['native/app/menu.js', 'native/app/settings/account.js', 'native/app/artist/console/[id].js', 'lib/supabaseAuth.js', 'components/AccountDataControls.jsx']) {
    const calls = read(p).match(/auth\.signOut\([^)]*\)/g) || [];
    assert.ok(calls.length > 0, `${p} signs out somewhere`);
    for (const c of calls) assert.match(c, /scope: '(local|global)'/, `${p}: ${c} says which devices`);
  }
  // "Every device" still exists, as its own deliberate button.
  assert.match(read('native/app/settings/account.js'), /async function logOutEverywhere\(\)[\s\S]{0,200}signOut\(\{ scope: 'global' \}\)/);
});

test('the console says so when its phone has been signed out, instead of going quiet', () => {
  const src = read('native/app/artist/console/[id].js');
  // Opening, the heartbeat and End show each notice a 401.
  assert.match(src, /if \(r\.status === 401\) \{ setSignedOut\(true\); return; \}/);
  assert.match(src, /if \(!stop && r\.status === 401\) setSignedOut\(true\);/);
  assert.match(src, /else if \(r\.status === 401\) setSignedOut\(true\);/);
  assert.match(src, /You have been signed out on this phone/);
  assert.match(src, /Your show is still live/);
  // And signing in again brings the artist straight back to this show.
  assert.match(src, /router\.replace\(`\/login\?next=\$\{encodeURIComponent\(`\/artist\/console\/\$\{id\}`\)\}`\)/);
  assert.match(read('native/app/login.js'), /router\.replace\(typeof next === 'string' && next \? next : '\/discover'\)/);
  // A failed End show now gives the server's own reason when it has one.
  assert.match(src, /setErr\(r\.data\?\.error \|\| 'We could not end the show\. Try the hold again\.'\)/);
});
