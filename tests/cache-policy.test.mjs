// tests/cache-policy.test.mjs
// ─────────────────────────────────────────────────────────────
// "This app is one that thousands, and tens to hundreds of thousands,
// will use at the same time." — Korey, 1 Dec.
//
// Every viewer's screen asks for the show's state every five seconds
// and for new comments every three. These tests pin the change that
// takes that load off our own server and the database, and the one rule
// that makes it safe: nothing about one viewer is ever in an answer
// that is shared between viewers.
// ─────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PUBLIC_SHOW_CACHE, PUBLIC_CHAT_CACHE, PRIVATE_NO_STORE, isAnonymous, originRequestsPerSecond,
} from '../lib/cachePolicy.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
const req = (headers = {}) => ({ headers: { get: (k) => headers[k.toLowerCase()] ?? null } });

test('the arithmetic: what reaches our server at a hundred thousand viewers, before and after', () => {
  // Before: everyone who asks, reaches us.
  assert.equal(originRequestsPerSecond({ viewers: 100_000, intervalS: 5 }), 20_000);
  assert.equal(Math.round(originRequestsPerSecond({ viewers: 100_000, intervalS: 3 })), 33_333);

  // After: one stored answer per show per freshness window. Twenty
  // shows on air at once, a hundred thousand people between them.
  assert.equal(originRequestsPerSecond({ viewers: 100_000, intervalS: 5, cacheS: 2, variants: 20 }), 10);
  // Chat: each show has a handful of "since comment N" positions live.
  assert.equal(originRequestsPerSecond({ viewers: 100_000, intervalS: 3, cacheS: 1, variants: 20 * 4 }), 80);

  // It never makes things worse: three viewers are three requests.
  assert.equal(originRequestsPerSecond({ viewers: 3, intervalS: 3, cacheS: 1, variants: 80 }), 1);
  // And it does not depend on the audience at all once it is large.
  assert.equal(
    originRequestsPerSecond({ viewers: 10_000, intervalS: 5, cacheS: 2, variants: 20 }),
    originRequestsPerSecond({ viewers: 1_000_000, intervalS: 5, cacheS: 2, variants: 20 }),
  );
});

test('the headers are ones the CDN will act on, and short enough to still feel live', () => {
  const parse = (h) => Object.fromEntries(h.split(',').map((p) => p.trim().split('=')).map(([k, v]) => [k, v === undefined ? true : Number(v)]));
  const show = parse(PUBLIC_SHOW_CACHE);
  const chat = parse(PUBLIC_CHAT_CACHE);

  for (const h of [show, chat]) {
    assert.equal(h.public, true);
    assert.ok(h['s-maxage'] >= 1, 'stored at the edge at all');
    assert.ok(h['stale-while-revalidate'] >= 1, 'an expiry is refreshed by one request, not by everyone at once');
    assert.ok(h['stale-if-error'] >= 15, 'and a blip on our side leaves viewers with their screen');
    assert.ok(!('max-age' in h), 'the browser itself keeps nothing');
  }
  // Show state is never older than the poll that fetches it could
  // already be late; chat is quicker than that.
  assert.ok(show['s-maxage'] + show['stale-while-revalidate'] <= 5);
  assert.ok(chat['s-maxage'] + chat['stale-while-revalidate'] <= 3);

  assert.equal(PRIVATE_NO_STORE, 'private, no-store');
});

test('only a request that says nothing about who is asking may have a shared answer', () => {
  assert.equal(isAnonymous(req()), true);
  assert.equal(isAnonymous(req({ authorization: 'Bearer abc' })), false);
  assert.equal(isAnonymous(null), true);
});

test('the show route shares the anonymous answer and never the personal one', () => {
  const route = code('app/api/viewer/show/[id]/route.js');
  assert.match(route, /const cache = isAnonymous\(request\) \? PUBLIC_SHOW_CACHE : PRIVATE_NO_STORE;/);
  // The header is set from that one decision, on the found and the
  // not-found answer alike, and nowhere is a shared header hard-coded.
  assert.equal((route.match(/headers\.set\('Cache-Control', cache\)/g) || []).length, 2);
  assert.ok(!/headers\.set\('Cache-Control', PUBLIC_SHOW_CACHE\)/.test(route));
  // The personal fields are only ever filled in for a signed-in caller,
  // which is exactly the case that is not shared.
  assert.match(route, /if \(prompt && session\.user\) \{/);
  assert.match(route, /if \(session\.user\) \{/);

  const chat = code('app/api/viewer/comments/route.js');
  assert.match(chat, /headers\.set\('Cache-Control', isAnonymous\(request\) \? PUBLIC_CHAT_CACHE : PRIVATE_NO_STORE\)/);
  // The chat answer carries no user ids: it is built field by field.
  const get = chat.slice(chat.indexOf('export async function GET'), chat.indexOf('export async function POST'));
  const mapped = get.slice(get.indexOf('.map((c) => ({'), get.indexOf('}));') + 4);
  assert.ok(mapped.length > 0 && !/user_id|viewer_id|email/.test(mapped), 'nothing identifying is in the shared chat answer');
  // Only the POST sets anything from a session.
  assert.ok(!/requireSession|optionalSession/.test(get));
});

test('what is true of one viewer has its own route: signed-in, never stored, about nobody else', () => {
  const me = code('app/api/viewer/show/[id]/me/route.js');
  assert.match(me, /const session = await requireSession\(request\);/);
  assert.match(me, /res\.headers\.set\('Cache-Control', PRIVATE_NO_STORE\);/);
  assert.ok(!/PUBLIC_/.test(me));
  // Every read is scoped to the caller's own id.
  const reads = me.match(/\.eq\('(user_id|follower_id)', userId\)/g) || [];
  assert.equal(reads.length, 3);
  assert.match(me, /const userId = session\.user\.id;/);
  // Limited per person, not per address.
  assert.match(me, /rateLimit\(`viewer-show-me:\$\{session\.user\.id\}`/);
});

test('both viewer screens poll the shared answer without a sign-in and ask for their own facts once', () => {
  const web = code('components/viewer/ShowScreen.jsx');
  const phone = code('native/app/show/[id].js');

  // The poll: no accessToken, so the CDN may store it.
  assert.match(web, /await api\(`\/api\/viewer\/show\/\$\{showId\}`\);/);
  assert.match(phone, /await api\(`\/api\/viewer\/show\/\$\{id\}`\);/);
  for (const src of [web, phone]) {
    assert.ok(!/api\(`\/api\/viewer\/show\/\$\{(?:showId|id)\}`, \{ accessToken \}\)/.test(src), 'the poll does not carry the sign-in');
    assert.ok(!/api\(`\/api\/viewer\/comments\?[^`]*`, \{ accessToken/.test(src), 'nor does the chat poll');
  }

  // Their own facts: the /me route, in an effect keyed on the sign-in,
  // not on a timer.
  assert.match(web, /api\(`\/api\/viewer\/show\/\$\{showId\}\/me`, \{ accessToken \}\)/);
  assert.match(phone, /api\(`\/api\/viewer\/show\/\$\{id\}\/me`, \{ accessToken \}\)/);
  for (const src of [web, phone]) {
    const at = src.indexOf('/me`, { accessToken })');
    const effect = src.slice(src.lastIndexOf('useEffect(', at), src.indexOf('}, [', at) + 40);
    assert.ok(!/setInterval/.test(effect), 'asked once, not polled');
    assert.match(effect, /accessToken\]/);
  }

  // A shared answer always says "not following"; it must not undo what
  // the viewer's own request or their own tap established.
  assert.match(web, /const payload = useMemo\(\(\) => \(shared \? \{ \.\.\.shared, following: mine\.following, reminded: mine\.reminded \} : shared\), \[shared, mine\]\);/);
  assert.match(phone, /setP\(\(prev\) => \(\{ \.\.\.r\.data, following: Boolean\(prev\?\.following\), reminded: Boolean\(prev\?\.reminded\) \}\)\);/);
});
