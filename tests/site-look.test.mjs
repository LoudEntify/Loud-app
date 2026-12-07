// tests/site-look.test.mjs — the website's own pages wear the live site's look.
//
// Korey, 7 Dec 2026: "we copy the current look on loudentify.app to the
// staging web app." The homepage, sign-in and dashboards are the live
// site's own files (held by fingerprint in front-door, sign-in and
// dashboards tests). The pages here do not exist on the live site (What's
// on, For artists, For fans, Pricing, About, Help, Contact, Get the app,
// the legal pages, a show's share page), so there is nothing to copy file
// for file. What they take is the live site's frame (its navigation bar
// and footer, the very components) and its vocabulary: colours, corners,
// type and buttons, read out of its stylesheets. These tests hold both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('app/site.css').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (sel) => { const m = css.match(new RegExp(`(?:^|\\n|\\} )${sel.replace(/[.[\]"=]/g, '\\$&')} \\{([^}]*)\\}`)); assert.ok(m, `no rule for ${sel}`); return m[1]; };

test('the frame is the live site\'s navigation bar and footer, placed as the homepage places them', () => {
  const shell = read('components/site/SiteShell.jsx');
  assert.match(shell, /import Navbar from '\.\.\/Navbar';/);
  assert.match(shell, /import Footer from '\.\.\/Footer';/);
  const order = ['className="w-skip"', '<Navbar />', 'className={`w-root', '<main id="main"', '</main>', '<Footer />', '<CookieBanner edge />'];
  let at = -1; for (const piece of order) { const i = shell.indexOf(piece, at + 1); assert.ok(i > at, `${piece} in order`); at = i; }
  // beside the page, not inside it, so the page's styles cannot reach them
  const rootOpen = shell.indexOf('className={`w-root'), rootClose = shell.indexOf('</div>', rootOpen);
  assert.ok(shell.indexOf('<Navbar />') < rootOpen && shell.indexOf('<Footer />') > rootClose && shell.indexOf('<CookieBanner') > rootClose);
  assert.doesNotMatch(shell, /^\s*['"]use client['"]/, 'the frame has no state of its own');
  assert.equal(existsSync(new URL('../components/site/SiteFooter.jsx', import.meta.url)), false, 'the old footer is gone');
});

test('no page still asks the frame for the old header\'s button', () => {
  const files = ['app/about/page.js', 'app/artists/page.js', 'app/fans/page.js', 'app/pricing/page.js', 'app/whats-on/page.js', 'app/help/page.js', 'app/help/[slug]/page.js', 'app/contact/page.js', 'app/get-app/page.js', 'app/s/[id]/page.js', 'components/site/LegalPage.jsx'];
  for (const f of files) { const src = read(f); assert.match(src, /<SiteShell[ >]/, `${f} uses the frame`); assert.doesNotMatch(src, /<SiteShell cta=/, `${f} passes cta`); }
});

test('the old light header and footer styles are gone from the stylesheet', () => {
  for (const gone of ['.w-header', '.w-nav', '.w-menu', '.w-footer', '.w-logo']) assert.ok(!css.includes(gone), `${gone} is still styled`);
});

test('the page is the live site\'s: its dark ground, its text, its typeface', () => {
  const root = rule('.w-root');
  assert.match(root, /--w-bg: #080d13;/);          // styles/streaming-home.module.css .page --bg
  assert.match(root, /--w-text: #fdfffc;/);
  assert.match(root, /--w-teal: #2ec4b6;/);
  assert.match(root, /--w-teal-soft: #7ee4d4;/);   // its small capitals and focus ring
  assert.match(root, /--w-panel: #101a24;/);       // styles/AccountDashboard.module.css .card
  assert.match(root, /background: var\(--w-bg\); color: var\(--w-text\);/);
  assert.match(root, /font-family: Arial, Helvetica, sans-serif;/);
  assert.match(root, /padding-top: 76px;/, 'clear of the fixed navigation bar (--nav-height in styles/Navbar.module.css)');
  assert.match(read('styles/Navbar.module.css'), /--nav-height: 76px;/);
  assert.match(read('styles/streaming-home.module.css'), /--bg: #080d13;/);
});

test('buttons are the live site\'s: teal for the main action, a hairline for the rest, small corners', () => {
  assert.match(rule('.w-pill'), /border-radius: 6px;/);
  assert.match(css, /\.w-pill-ink, \.w-pill-teal \{ background: var\(--w-teal\); color: var\(--w-on-teal\); \}/);
  assert.match(css, /\.w-pill-outline, \.w-pill-outline-light \{ border: 1px solid #ffffff40;/);
  assert.match(rule('.w-card'), /background: var\(--w-panel\); border: 1px solid var\(--w-line\); border-radius: 14px;/);
  assert.match(rule('.w-input'), /border: 1px solid #ffffff24;[^}]*border-radius: 7px|border-radius: 7px;[^}]*border: 1px solid #ffffff24;/);
  assert.match(rule('.w-eyebrow'), /letter-spacing: \.17em;[^}]*color: var\(--w-teal-soft\);/);
});

test('where these pages are sized by us and not by the live site: nothing tapped is under 44px, body text is not under 14px', () => {
  // docs/CLAUDE.md section 6. The live site's own controls go down to 30px
  // and its text to 9px; these pages are ours, so they keep our floors.
  for (const [sel, prop] of [['.w-pill', 'min-height'], ['.w-chip', 'min-height'], ['.w-legal-nav a', 'min-height'], ['.w-input', 'height'], ['.w-share-url', 'min-height']]) {
    const m = rule(sel).match(new RegExp(`${prop}: (\\d+)px`)); assert.ok(m && Number(m[1]) >= 44, `${sel} ${prop} is ${m && m[1]}`);
  }
  assert.match(css, /\.w-social a, \.w-social button \{ width: 44px; height: 44px;/);
  for (const sel of ['.w-lead', '.w-note', '.w-card', '.w-prose', '.w-chip', '.w-pill']) {
    const m = rule(sel).match(/font-size: (\d+)px/); assert.ok(m && Number(m[1]) >= 14, `${sel} text is ${m && m[1]}px`);
  }
});

test('no page in the frame paints a light panel of its own', () => {
  const files = ['app/about/page.js', 'app/artists/page.js', 'app/fans/page.js', 'app/pricing/page.js', 'app/whats-on/page.js', 'app/help/page.js', 'app/help/[slug]/page.js', 'app/contact/page.js', 'app/get-app/page.js', 'app/s/[id]/page.js', ...readdirSync(new URL('../components/site/', import.meta.url)).filter((f) => f !== 'DemoScreens.jsx').map((f) => `components/site/${f}`)];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /rgba\(255, ?255, ?255, ?\.[5-9]/, `${f} has a near-white inline background`);
    assert.doesNotMatch(src, /background: 'rgba\(1, ?22, ?39, ?\.0\d\)'/, `${f} has an ink-on-light inline tint, invisible on the dark page`);
    assert.doesNotMatch(src, /loudentify-on-light/, `${f} uses the logo drawn for a light page`);
  }
});

test('the cookie banner sits at the bottom edge on pages with no tab bar', () => {
  assert.match(read('components/viewer/CookieBanner.jsx'), /export default function CookieBanner\(\{ edge = false \}\)/);
  assert.match(read('app/viewer.css'), /\.v-cookie-edge \{ bottom: 12px; \}/);
  assert.match(read('app/page.js'), /<CookieBanner edge \/>/);
});
