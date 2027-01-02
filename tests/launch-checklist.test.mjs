// The launch checklist (docs/LAUNCH_CHECKLIST.md), held in place.
//
// Korey, 30 Dec 2026: "Review ... for all the 32 concerns ... Correct
// where they have not been implemented and ensure any future build is
// based on these considerations."
//
// Each test here is one of the 32 points that a machine can check. A
// new route, screen or query that breaks one fails here, with the point
// it broke. The points a machine cannot check are in docs/CLAUDE.md
// section 12 and are answered in each pull request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plainTerm, containsValue, containsAny, eqValue } from '../lib/safeFilter.js';
import { rateLimit, sharedRateLimit, overLimit, LIMITS } from '../lib/rateLimit.js';
import { timedFetch, SERVER_CALL_TIMEOUT_MS } from '../lib/freshFetch.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
function walk(dir, keep, out = []) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (name === 'node_modules' || name.startsWith('.') || name === 'out') continue;
    const p = `${dir}/${name}`;
    if (fs.statSync(path.join(root, p)).isDirectory()) walk(p, keep, out); else if (keep(p)) out.push(p);
  }
  return out;
}
const routes = walk('app/api', (p) => p.endsWith('/route.js'));

test('point 18: text a person typed is never pasted into a database filter', () => {
  // The helper.
  assert.equal(plainTerm('  Kofi   Mensah '), 'Kofi Mensah');
  assert.equal(plainTerm('100%_real*\\'), '100 real');
  assert.equal(plainTerm('x'.repeat(200)).length, 60);
  assert.equal(containsValue('%%%'), null, 'only wildcards is nothing to search for');
  assert.equal(containsValue('say "hi"'), '"%say \\"hi\\"%"');
  assert.equal(containsAny(['display_name', 'username'], 'zzz%,created_at.gte.2000-01-01'), 'display_name.ilike."%zzz ,created at.gte.2000-01-01%",username.ilike."%zzz ,created at.gte.2000-01-01%"', 'the comma stays inside the quotes, where it is only a comma');
  assert.throws(() => containsAny(['display_name', 'x); drop'], 'a'), /not a column name/);
  // One exact value that is not an id the server made (an email address): quoted too.
  assert.equal(eqValue('a.b+c@example.com'), '"a.b+c@example.com"');
  assert.equal(eqValue('x",role.eq."admin'), '"x\\",role.eq.\\"admin"', 'a quote typed into it stays inside the quotes');
  // Every .or() and .filter() built from a template in server and shared code:
  // what goes into it must be an id the server already holds, never request text.
  const OK_INSIDE = /^\$\{(eqValue\(.*\)|auth\.user\.id|session\.user\.id|userId|me|uid|show\.id|showId|user\.id|id|artistId|[a-zA-Z.]*[uU]serId|[a-zA-Z.]*\.user\.id)\}$/;
  const bad = [];
  for (const f of [...routes, ...walk('lib', (p) => p.endsWith('.js'))]) {
    const src = read(f);
    for (const m of src.matchAll(/\.(or|filter|not)\(`([^`]*)`/g)) {
      for (const hole of m[2].match(/\$\{(?:[^{}]|\([^)]*\))*\}/g) || []) if (!OK_INSIDE.test(hole)) bad.push(`${f}: .${m[1]}(\`…${hole}…\`)`);
    }
  }
  assert.deepEqual(bad, [], 'use containsAny() from lib/safeFilter.js for typed text');
});

test('point 15: a ceiling on every API route, and a shared limit where a loop costs money or fills a table', async () => {
  const mw = read('middleware.js');
  assert.match(mw, /if \(url\.pathname\.startsWith\('\/api\/'\) && !API_NET_EXEMPT\.some/);
  assert.match(mw, /export const API_NET = \{ limit: 1200, windowMs: 60000 \}/);
  assert.match(mw, /API_NET_EXEMPT = \['\/api\/egress\/webhook', '\/api\/wallet\/webhook'\]/, 'only the two signed webhooks are left out');
  // Every signed-in route goes through one of the two checks, and both count the account.
  const verify = read('lib/verifyArtistAuth.js');
  assert.equal((verify.match(/const stop = busy\(userData\.user\.id\);/g) || []).length, 2);
  // The shared limit, by name, on the routes it protects.
  const uses = { booking: 'app/api/artist/shows/route.js', invite_accept: 'app/api/artist/invite/accept/route.js', stage: 'app/api/artist/shows/[id]/stage/route.js', checkout: 'app/api/wallet/checkout/route.js', cashout: 'app/api/wallet/cashout/route.js', account_close: 'app/api/account/close/route.js', artist_search: 'app/api/artists/search/route.js', camera_pair: 'app/api/camfeed/pair/route.js', clip_cut: 'app/api/clips/route.js', message_send: 'app/api/messages/route.js', message_report: 'app/api/messages/report/route.js' };
  for (const [name, file] of Object.entries(uses)) assert.match(read(file), new RegExp(`await limited\\((admin|getSupabaseAdmin\\(\\)), '${name}', \\{`), `${file} asks the ${name} limit`);
  for (const file of ['app/api/tracks/upload-url/route.js', 'app/api/broll/upload-url/route.js']) assert.match(read(file), /await limited\(admin, 'upload_link', \{ userId: auth\.user\.id \}\)/);
  assert.deepEqual(Object.keys(LIMITS).sort(), [...Object.keys(uses), 'upload_link'].sort(), 'a limit with no route, or a route with no limit');
  // The pairing code is the one of these with no sign-in: it is counted by address, before the code is looked at.
  const pair = read('app/api/camfeed/pair/route.js');
  assert.ok(pair.indexOf("await limited(admin, 'camera_pair', { request })") < pair.indexOf('return redeemCode('));
  // The counter itself: shared when the database answers, in memory when it does not, never closed.
  const db = { n: 0, rpc: async (fn, args) => { db.n += 1; assert.equal(fn, 'rate_limit_hit'); return { data: db.n <= args.p_limit, error: null }; } };
  const tries = []; for (let i = 0; i < 4; i += 1) tries.push(await sharedRateLimit(db, 't:1', { limit: 3, windowSeconds: 60 }));
  assert.deepEqual(tries.map((t) => [t.ok, t.shared]), [[true, true], [true, true], [true, true], [false, true]]);
  const down = { rpc: async () => ({ data: null, error: { message: 'timeout' } }) };
  const k = `t:down:${Date.now()}`;
  const fall = []; for (let i = 0; i < 3; i += 1) fall.push(await sharedRateLimit(down, k, { limit: 2, windowSeconds: 60 }));
  assert.deepEqual(fall.map((t) => [t.ok, t.shared]), [[true, false], [true, false], [false, false]], 'a database that cannot be asked falls back to counting in memory');
  const over = await overLimit({ rpc: async () => ({ data: false, error: null }) }, 'booking', { userId: 'u1' });
  assert.deepEqual([over.status, over.error], [429, 'That is too many tries in a short time. Wait a little and try again.'], 'words a person can act on, no code');
  await assert.rejects(() => overLimit(db, 'nothing_by_this_name', {}), /no limit named/);
  assert.equal(rateLimit(`t:mem:${Date.now()}`, { limit: 1 }).ok, true);
});

test('point 20: HTTPS only, and the headers that go with it, on every response', () => {
  const cfg = read('next.config.js');
  assert.match(cfg, /source: '\/\(\.\*\)',/);
  for (const h of ["'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains'", "'X-Content-Type-Options', value: 'nosniff'", "'X-Frame-Options', value: 'SAMEORIGIN'", "'Referrer-Policy', value: 'strict-origin-when-cross-origin'", "'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(self)'"]) assert.ok(cfg.includes(h), h);
  assert.match(cfg, /'Content-Security-Policy', value: "frame-ancestors 'self'"/);
});

test('point 26: every outside call the server makes has a time limit', async () => {
  // The database and its storage: one choke point.
  assert.match(read('lib/supabaseAdmin.js'), /global: \{ fetch: \(input, init\) => timedFetch\(input, init\) \}/);
  let seen = null;
  await timedFetch('https://example.invalid/x', { method: 'GET' }, async (_u, init) => { seen = init; return { ok: true }; });
  assert.ok(seen.signal instanceof AbortSignal, 'a call with no limit of its own is given one');
  assert.equal(seen.cache, 'no-store');
  assert.equal(SERVER_CALL_TIMEOUT_MS, 15000);
  const own = AbortSignal.timeout(50);
  await timedFetch('https://example.invalid/x', { signal: own }, async (_u, init) => { seen = init; return { ok: true }; });
  assert.equal(seen.signal, own, 'a caller that brings its own keeps it');
  // Every other call to another company's server.
  const missing = [];
  for (const f of [...routes, ...walk('lib', (p) => p.endsWith('.js'))]) {
    const src = read(f);
    // lib/spike is the laptop side of a spike and runs in a browser. The waiting-list route is the live
    // site's own file, kept byte for byte (tests/front-door.test.mjs); its one outside call is listed in
    // docs/LAUNCH_CHECKLIST.md as the exception.
    if (/^'use client'/.test(src) || f.startsWith('lib/spike/') || f === 'app/api/waitlist/route.js') continue;
    for (const m of src.matchAll(/await (?:this\.)?fetch\((`https?:|'https?:|url,|`\$\{STRIPE_API\})[\s\S]{0,400}?\)\s*;/g)) if (!/signal/.test(m[0])) missing.push(`${f}: ${m[0].slice(0, 70).replace(/\s+/g, ' ')}`);
  }
  assert.deepEqual(missing, []);
  assert.match(read('lib/paymentProvider.js'), /signal: AbortSignal\.timeout\(15000\),[\s\S]{0,400}'Idempotency-Key': `intent_\$\{intentId\}`/, 'the payment call can be given up on because a second try is safe (point 25)');
  // The website's and the phone's own request helpers give up too, and say so in words.
  for (const f of ['lib/viewerApi.js', 'native/src/api.js']) {
    const src = read(f);
    assert.match(src, /export const API_TIMEOUT_MS = 20000;/, f);
    assert.match(src, /return \{ ok: false, status: 0, data: \{ error: NO_ANSWER \}/, `${f}: no connection is an answer, not an exception`);
    assert.match(src, /NO_ANSWER = 'We could not reach Loudentify\. Check your connection and try again\.'/);
  }
});

test('point 31: a health check that says alive or not, and nothing else', () => {
  const route = read('app/api/health/route.js');
  assert.match(route, /\.from\('shows'\)\.select\('id'\)\.limit\(1\)\.abortSignal\(AbortSignal\.timeout\(DB_LIMIT_MS\)\)/);
  assert.match(route, /status: database \? 200 : 503/);
  assert.ok(!/error\.message[^)]*\}\s*,?\s*\{ status/.test(route) && !/details|hint/.test(route), 'why it is down stays in the server log');
  assert.match(route, /rateLimit\(clientKey\(request, 'health'\)/);
  assert.match(read('scripts/route-auth-check.mjs'), /'health\/route\.js': \{\s*status: 'settled',/);
  const watch = read('.github/workflows/watch.yml');
  assert.match(watch, /cron: '\*\/15 \* \* \* \*'/);
  assert.match(watch, /\/api\/health/);
});

test('point 10: nobody is shown a code for being signed out', () => {
  const verify = read('lib/verifyArtistAuth.js');
  assert.match(verify, /const SIGNED_OUT = 'You are signed out\. Sign in again to carry on\.';/);
  assert.ok(!/Missing Authorization header|Invalid or expired session/.test(verify));
});

test('point 5: a picture somebody uploaded is only fetched when it is near the screen', () => {
  const eager = [];
  for (const f of [...walk('components', (p) => p.endsWith('.jsx')), ...walk('app', (p) => p.endsWith('page.js'))]) {
    for (const m of read(f).matchAll(/<img src=\{[^}]*(avatar_url|cover_url)[^}]*\}[^>]*>/g)) if (!/loading="lazy"/.test(m[0])) eager.push(`${f}: ${m[0].slice(0, 60)}`);
  }
  // The one large portrait at the top of an artist's own public page is the first thing on that screen.
  assert.deepEqual(eager.filter((e) => !e.startsWith('components/ArtistProfilePublic.jsx')), []);
});

test('point 14: no secret is named in code that runs in a browser or on a phone', () => {
  const SECRET = /(SUPABASE_SERVICE_ROLE_KEY|LIVEKIT_API_SECRET|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|YOUTUBE_CLIENT_SECRET|YOUTUBE_TOKEN_KEY|LIVEKIT_S3_SECRET|TURNSTILE_SECRET)/;
  const leaks = [];
  for (const f of [...walk('components', (p) => /\.(jsx|js)$/.test(p)), ...walk('native/app', (p) => p.endsWith('.js')), ...walk('native/src', (p) => p.endsWith('.js') && !p.includes('/spike/'))]) if (SECRET.test(read(f))) leaks.push(f);
  for (const f of walk('lib', (p) => p.endsWith('.js'))) { const src = read(f); if (/^'use client'/.test(src) && SECRET.test(src)) leaks.push(f); }
  assert.deepEqual(leaks, []);
  // Anything the browser is handed by name is public by its name.
  const pub = new Set();
  for (const f of [...walk('components', (p) => /\.(jsx|js)$/.test(p)), ...walk('app', (p) => /\.(jsx|js)$/.test(p) && !p.includes('/api/'))]) for (const m of read(f).matchAll(/process\.env\.([A-Z0-9_]+)/g)) if (/^'use client'/.test(read(f))) pub.add(m[1]);
  assert.deepEqual([...pub].filter((n) => !n.startsWith('NEXT_PUBLIC_') && n !== 'NODE_ENV'), []);
});

test('point 3: the migration that adds the missing indexes names every one, and its rollback drops the same', () => {
  const up = read('supabase/migrations/20261230170000_launch_checklist.sql');
  const down = read('supabase/rollbacks/20261230170000_launch_checklist.sql');
  const made = [...up.matchAll(/create index if not exists (\w+_fk_idx)/g)].map((m) => m[1]);
  assert.equal(made.length, 29);
  for (const name of made) assert.ok(down.includes(`public.${name}`), `the rollback drops ${name}`);
  assert.match(up, /notify pgrst, 'reload schema';\s*$/);
});

test('the rules for every future piece are written where the build reads them', () => {
  const rules = read('docs/CLAUDE.md');
  assert.match(rules, /## 12\. The launch checklist/);
  for (const word of ['lib/safeFilter.js', 'lib/rateLimit.js', 'tests/launch-checklist.test.mjs', 'docs/LAUNCH_CHECKLIST.md', 'Skeleton', '25 to 50']) assert.ok(rules.includes(word), `the rules mention ${word}`);
  const list = read('docs/LAUNCH_CHECKLIST.md');
  for (let n = 1; n <= 32; n += 1) assert.match(list, new RegExp(`\\n\\| ${n} \\|`), `point ${n} has a row`);
});

test('every file a route or a screen imports by path is there', () => {
  // A wrong number of "../" passes every unit test and fails only when the site is built.
  // Found on 30 Dec, in the first build of this very change.
  const missing = [];
  const files = [...walk('app', (p) => /\.(js|jsx)$/.test(p)), ...walk('components', (p) => /\.(js|jsx)$/.test(p)), ...walk('lib', (p) => p.endsWith('.js')), 'middleware.js'];
  for (const f of files) {
    for (const m of read(f).matchAll(/^\s*import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      const target = path.join(root, path.dirname(f), m[1]);
      const found = ['', '.js', '.jsx', '.cjs', '.mjs', '.json', '.css', '/index.js', '/index.jsx'].some((ext) => fs.existsSync(target + ext) && fs.statSync(target + ext).isFile());
      if (!found) missing.push(`${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});
