// tests/web-button-styles.test.mjs — the website's resets never outweigh
// its classes.
//
// Found on running staging on 7 Dec 2026: app/viewer.css reset buttons with
// `.v-root button { background: none; padding: 0; border-radius: 0 }`. That
// selector is one class and one element, and every button class in the file
// is one class, so the reset won. Sixty-odd <button class="v-btn ..."> were
// drawn as bare words, chips were squares, a teal link-button took the
// page's text colour, and .v-link lost its underline. app/site.css had the
// same fault for <button class="w-pill ...">. The phone app was never
// affected (it does not use these files).
//
// The fix is to give the resets no weight (:where). These tests hold that:
// a reset in either file may not be written in a way that can beat a class.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

// Every selector in the file, split on commas, with its rule body.
function selectors(css) {
  const out = [];
  for (const m of noComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const sel of m[1].split(/,(?![^()]*\))/)) out.push({ sel: sel.trim(), body: m[2] });
  }
  return out;
}

// A selector that ends on a bare element (button, a, input, h1 ...) under a
// root class is a reset. It is only safe when the root class is inside :where.
const BARE = /^\.(v|w)-root\s+(button|a|input|textarea|select|h[1-6]|p)(::?[a-z-]+)?$/;

for (const file of ['app/viewer.css', 'app/site.css']) {
  test(`${file}: no reset is written so that it can outweigh a class`, () => {
    const heavy = selectors(read(file)).filter((r) => BARE.test(r.sel)).map((r) => r.sel);
    assert.deepEqual(heavy, [], `these resets beat every single-class rule: ${heavy.join(' | ')}`);
  });
}

test('app/viewer.css: the button, link and field resets are there, and weigh nothing', () => {
  const css = noComments(read('app/viewer.css'));
  assert.match(css, /:where\(\.v-root\) :where\(button\) \{[^}]*background: none;[^}]*padding: 0;/);
  assert.match(css, /:where\(\.v-root\) :where\(a\) \{ color: inherit; text-decoration: none; \}/);
  assert.match(css, /:where\(\.v-root\) :where\(button, input, textarea, select\) \{ font-family: inherit; font-size: inherit; \}/);
});

test('app/site.css: the button and field resets are there, and weigh nothing', () => {
  const css = noComments(read('app/site.css'));
  assert.match(css, /:where\(\.w-root\) :where\(button\) \{ cursor: pointer; border: 0; background: none; \}/);
  assert.match(css, /:where\(\.w-root a\) \{ color: inherit; text-decoration: none; \}/);
});

test('the button classes the resets used to flatten still say what a button looks like', () => {
  const css = noComments(read('app/viewer.css'));
  for (const rule of [/\.v-btn \{[^}]*padding: 0 18px;[^}]*border-radius: 22px;/, /\.v-btn-teal \{ background: var\(--silk-teal\); color: var\(--ink\); \}/, /\.v-btn-ink \{ background: var\(--silk-ink\); color: var\(--porcelain\); \}/, /\.v-chip \{[^}]*padding: 0 16px;[^}]*border-radius: 18px;/, /\.v-link \{[^}]*text-decoration: underline;/]) assert.match(css, rule);
});

test('the pilot stylesheet\'s page-wide button rule stays out of the newer surfaces', () => {
  // components/reactions.css rounds and emboldens every <button> on the
  // page. With the resets weightless it would reach plain buttons inside
  // .v-root and .w-root on any visit where it had been loaded, and not on
  // others. It names them as out of bounds instead.
  const css = noComments(read('components/reactions.css'));
  assert.match(css, /\nbutton:not\(:where\(\.v-root \*, \.w-root \*\)\) \{/);
  assert.doesNotMatch(css, /\nbutton \{/);
});
