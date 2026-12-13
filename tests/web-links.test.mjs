// tests/web-links.test.mjs — no link on the website points at a page that
// is not there.
//
// Korey, 7 Dec 2026: "Add Camera is showing the 404." The button on the
// web Kit Check was `href="/camera"`. /camera is a route in the phone app
// and has never been a page on the website. Nothing checked that a link
// written in a component leads somewhere, so it shipped.
//
// This reads every address written as a literal in the website's own
// code (an href, a router.push, a router.replace, a redirect) and checks
// that the app directory has a page or a route for it. Addresses built
// from variables cannot be read this way; the ones with a fixed start
// (`/show/${id}`) are checked up to the variable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');

function walk(dir, out = []) {
  for (const name of readdirSync(new URL(`${dir}/`, ROOT))) {
    const p = `${dir}/${name}`;
    if (statSync(new URL(p, ROOT)).isDirectory()) walk(p, out);
    else if (/\.(js|jsx)$/.test(name)) out.push(p);
  }
  return out;
}

// every route the app directory serves, as a list of segment lists
const ROUTES = walk('app').filter((p) => /\/(page|route)\.js$/.test(p)).map((p) => p.replace(/^app\/?/, '').replace(/\/?(page|route)\.js$/, '').split('/').filter(Boolean).filter((s) => !/^\(.*\)$/.test(s)));

// next.config.js rewrites: the source patterns, e.g. /@:username
const config = existsSync(new URL('next.config.js', ROOT)) ? read('next.config.js') : existsSync(new URL('next.config.mjs', ROOT)) ? read('next.config.mjs') : '';
const REWRITES = [...config.matchAll(/source:\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);

function served(path, { prefixOnly = false } = {}) {
  const clean = path.split('#')[0].split('?')[0];
  if (clean === '' || clean === '/') return true;
  if (existsSync(new URL(`public${clean}`, ROOT))) return true;
  if (REWRITES.some((src) => new RegExp(`^${src.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+\*?/g, '[^/]+')}`).test(clean))) return true;
  const want = clean.split('/').filter(Boolean);
  return ROUTES.some((route) => {
    if (prefixOnly ? route.length < want.length : route.length !== want.length) {
      // a catch-all takes any tail
      const i = route.findIndex((s) => s.startsWith('[...') || s.startsWith('[[...'));
      if (i === -1 || i > want.length) return false;
    }
    return want.every((seg, i) => { const r = route[i]; if (r === undefined) return route.some((s) => s.startsWith('[...') || s.startsWith('[[...')); return r === seg || /^\[.*\]$/.test(r); });
  });
}

const FILES = [...walk('app').filter((p) => !p.startsWith('app/api/')), ...walk('components')];

// literal addresses: href="/x", href: '/x', href={'/x'}, push('/x'), replace('/x'), redirect('/x')
const WHOLE = [/href=["'](\/[^"'#?{}$ ]*)[^"']*["']/g, /href:\s*["'](\/[^"'#?{}$ ]*)[^"']*["']/g, /href=\{["'](\/[^"'#?{}$ ]*)[^"']*["']\}/g, /\.(?:push|replace)\(["'](\/[^"'#?{}$ ]*)[^"']*["']\)/g, /redirect\(["'](\/[^"'#?{}$ ]*)[^"']*["']\)/g, /(?:actionHref|backHref)=["'](\/[^"'#?{}$ ]*)[^"']*["']/g];
// addresses with a fixed start and a variable tail: `/show/${id}`
const START = [/href=\{`(\/[a-z0-9/@-]+\/)\$\{/g, /\.(?:push|replace)\(`(\/[a-z0-9/@-]+\/)\$\{/g];

// Addresses that are right and that this cannot see as pages.
const KNOWN = new Set([
  '/api/artist/youtube/connect',   // a route, linked as a plain address on purpose
]);

test('there are routes to check against', () => {
  assert.ok(ROUTES.length > 60, `only ${ROUTES.length} routes found`);
  assert.ok(served('/artist/kit-check') && served('/cam/pair') && served('/settings/direction'));
  assert.equal(served('/camera'), false, '/camera is the phone app\'s route, not a page here');
});

test('every address written in the website\'s code has a page or a route', () => {
  const dead = [];
  for (const f of FILES) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const re of WHOLE) for (const m of src.matchAll(re)) { const p = m[1]; if (p.startsWith('//') || KNOWN.has(p)) continue; if (!served(p)) dead.push(`${f}: ${p}`); }
    for (const re of START) for (const m of src.matchAll(re)) { const p = m[1].replace(/\/$/, ''); if (!served(`${p}/x`) && !served(p, { prefixOnly: true })) dead.push(`${f}: ${m[1]}\${…}`); }
  }
  assert.deepEqual([...new Set(dead)].sort(), [], `links to pages that do not exist:\n${[...new Set(dead)].sort().join('\n')}`);
});

test('Add camera on the web Kit Check opens a panel, and the panel links to the page a camera pairs on', () => {
  const kit = read('components/artist/KitCheckScreen.jsx');
  assert.doesNotMatch(kit, /href="\/camera"/);
  assert.match(kit, /data-testid="kit-add-camera"/);
  const add = read('components/artist/AddCamera.jsx');
  assert.match(add, /`\$\{origin\}\/cam\/pair\?code=\$\{encodeURIComponent\(code\)\}`/);
  assert.ok(served('/cam/pair'));
  // the code is asked for the way the phone asks: one invite, for a rehearsal, with the next free job
  assert.match(add, /\{ action: 'invite', role: job, context: 'rehearsal' \}/);
  // Korey, 13 Dec: the person chooses Main, Close or Side; one is chosen as the panel opens
  assert.match(add, /firstCameraChoice\(sendingRoles, \{ mainHere \}\)/);
  assert.match(add, /cameraChoices\(sendingRoles\)/);
  assert.match(add, /data-testid=\{`\$\{testid\}-choice-\$\{c\.role\}`\}/);
  assert.match(add, /disabled=\{c\.taken \|\| Boolean\(state\.busy\)\}/, 'a camera that is connected cannot be chosen again');
  // changing the choice withdraws the unused code, and only the code
  assert.match(add, /action: 'revoke', id: old\.id, unused: true/);
  assert.match(read('app/api/camfeed/pair/route.js'), /if \(body\.unused === true\) pull = pull\.is\('used_at', null\)/);
  // Kit Check tells the panel when a phone already is the Main camera
  assert.match(kit, /livePairings\.map\(\(p\) => p\.role\)\.filter\(\(r\) => r && r !== 'director'\)/);
});
