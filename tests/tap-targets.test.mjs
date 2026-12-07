// tests/tap-targets.test.mjs — styles/tap-targets.css keeps to its two rules.
//
// The pages copied from the live site draw many controls smaller than the
// 44px docs/CLAUDE.md section 6 asks for. Their stylesheets are held byte
// for byte to the live site's, so the fix is a file of staging's own that
// (1) adds an invisible box behind each small control, and (2) on touch
// screens only, sets apart the few the live site places closer than 44px.
//
// What these tests hold:
//   - outside the touch-only block, the file may only declare things that
//     cannot be seen (so the look stays the live site's, pixel for pixel);
//   - every class it names still exists in the stylesheet it comes from
//     (a renamed class would silently drop its tap area);
//   - it is loaded on every page.
// The real area a finger can hit is measured in a browser by the site
// suite (tests/e2e/site.e2e.mjs, smallTaps).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('styles/tap-targets.css').replace(/\/\*[\s\S]*?\*\//g, '');
const touchAt = css.indexOf('@media (pointer: coarse)');
const always = css.slice(0, touchAt);
const touchOnly = css.slice(touchAt);

const declarations = (block) => [...block.matchAll(/\{([^{}]*)\}/g)].flatMap((m) => m[1].split(';').map((d) => d.trim()).filter(Boolean).map((d) => d.split(':')[0].trim()));

test('there is one touch-only block, and it is last', () => {
  assert.ok(touchAt > 0);
  assert.equal(css.indexOf('@media', touchAt + 1), -1, 'no second media block');
  assert.match(touchOnly.trim(), /\}\s*\}$/);
});

test('with a mouse, nothing in the file can change what is seen', () => {
  // position/z-index on the control, and the geometry of an empty box.
  const allowed = new Set(['position', 'z-index', 'content', 'left', 'top', 'width', 'height', 'transform']);
  const used = new Set(declarations(always));
  for (const d of used) assert.ok(allowed.has(d), `"${d}" is declared outside the touch-only block`);
  assert.match(always, /content: "";/, 'the box is empty');
  assert.doesNotMatch(always, /background|border|color|opacity|margin|padding|gap|font|display/);
});

test('the invisible box is at least 44 by 44, with a pixel to spare each side, and centred on its control', () => {
  // found in CI: a 44px box that starts part-way through a pixel covers 43
  // whole ones, and how wide a word is depends on the machine's typeface
  assert.match(always, /width: max\(100%, 46px\);\s*height: max\(100%, 46px\);\s*transform: translate\(-50%, -50%\);/);
  assert.match(always, /left: 50%;\s*top: 50%;/);
});

test('every class named exists in the stylesheet it comes from', () => {
  const named = [...new Set([...css.matchAll(/\[class\*="([A-Za-z-]+)_([A-Za-z]+)"\]/g)].map((m) => `${m[1]}_${m[2]}`))];
  assert.ok(named.length >= 30, `expected the full list, got ${named.length}`);
  for (const n of named) {
    const [file, cls] = [n.slice(0, n.lastIndexOf('_')), n.slice(n.lastIndexOf('_') + 1)];
    const sheet = read(`styles/${file}.module.css`);
    assert.match(sheet, new RegExp(`\\.${cls}\\b`), `.${cls} is no longer in styles/${file}.module.css`);
  }
});

test('a tick-box row gets no box laid over it', () => {
  // the box would cover the tick box itself (found by the site suite: the
  // box could not be ticked through it)
  assert.doesNotMatch(always, /consentRow|Auth_privacy/);
});

test('the touch-only rules outweigh the copied stylesheets, which load after this file', () => {
  const selectors = [...touchOnly.matchAll(/\n\s*([^{}\n]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@media'));
  assert.ok(selectors.length >= 8);
  for (const s of selectors) assert.ok(s.startsWith(':root '), `"${s}" needs :root in front to win`);
});

test('the touch-only rules give 44px to the controls the live site sets too close', () => {
  assert.match(touchOnly, /\[class\*="Footer_linkGroup"\] a \{[^}]*min-height: 46px;/);
  assert.match(touchOnly, /\[class\*="Waitlist_consentRow"\] \{[^}]*min-height: 46px;/);
  assert.match(touchOnly, /label\[class\*="Auth_privacy"\] \{ min-height: 46px; \}/);
  assert.match(touchOnly, /\.sidebar-item \{ min-height: 46px; \}/);
  assert.match(touchOnly, /\[class\*="PerformanceHero_indicators"\] \{ gap: 14px; \}/);   // 32 wide + 14 = 46 apart
  assert.match(touchOnly, /\[class\*="ExperienceCarousel_controls"\] \{ gap: 11px; \}/);  // 35 wide + 11 = 46 apart
  assert.match(touchOnly, /\[class\*="Footer_legal"\] a \{[^}]*min-width: 46px; min-height: 46px;/);
});

test('it is loaded once, for every page, by the root layout', () => {
  assert.match(read('app/layout.js'), /import '\.\.\/styles\/tap-targets\.css';/);
});

test('the copied stylesheets were not edited to do this', () => {
  // they are fingerprinted elsewhere (front-door, sign-in, dashboards); this
  // only says the reason out loud next to the file that depends on it.
  for (const f of ['Navbar', 'Footer', 'PerformanceHero', 'ExperienceCarousel', 'Waitlist', 'Auth', 'auth-page', 'AccountDashboard']) {
    assert.doesNotMatch(read(`styles/${f}.module.css`), /tap-target|44px rule/i);
  }
});
