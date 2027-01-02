// tests/app-frame.test.mjs — the screens inside the app wear the live
// site's frame and look.
//
// Korey, 7 Dec 2026: the look and function of loudentify.app on every
// staging page. On the live site a signed-in page sits under its
// navigation bar with its sidebar down the left. Staging's app screens had
// a tab bar and a light look of their own. lib/appFrame.js now decides the
// frame, components/viewer/ViewerShell.jsx draws it, and app/viewer.css
// carries the live look under one class, `v-live`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { frameOf, sidebarKeyFor, FRAMES } from '../lib/appFrame.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const viewer = noComments(read('app/viewer.css'));
const site = noComments(read('app/site.css'));

test('three frames, decided by what the screen passes', () => {
  assert.deepEqual([...FRAMES], ['framed', 'bare', 'immersive']);
  assert.equal(frameOf({}), 'framed');                                  // <ViewerShell>
  assert.equal(frameOf({ variant: 'dark' }), 'framed');                 // Discover
  assert.equal(frameOf({ tabs: false }), 'bare');                       // onboarding
  assert.equal(frameOf({ variant: 'dark', tabs: false }), 'immersive'); // show screen, console, controller, Kit Check
  assert.equal(frameOf(), 'framed');
});

// every page that uses the shell, and the frame it must get
const EXPECTED = {
  framed: ['app/discover/page.js', 'app/live/page.js', 'app/search/page.js', 'app/settings/page.js', 'app/settings/devices/page.js', 'app/settings/audio/page.js', 'app/profile/page.js', 'app/wallet/page.js', 'app/u/[username]/page.js', 'app/artist/create/page.js', 'app/artist/schedule/page.js', 'app/artist/earnings/page.js', 'app/artist/insights/page.js', 'app/artist/clips/new/page.js', 'app/artist/post-show/[id]/page.js', 'app/settings/direction/page.js', 'app/clip/[id]/page.js', 'app/messages/page.js'],
  bare: ['app/onboarding/page.js', 'app/artist/onboarding/page.js', 'app/artist/invite/[token]/page.js'],
  immersive: ['app/show/[id]/page.js', 'app/artist/console/[id]/page.js', 'app/artist/group/[id]/page.js', 'app/artist/control/[id]/page.js', 'app/artist/kit-check/page.js', 'app/spike/controller/page.js'],
};

function pagesUsingShell(dir = 'app') {
  const out = [];
  for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
    const p = `${dir}/${name}`;
    if (statSync(new URL(`../${p}`, import.meta.url)).isDirectory()) out.push(...pagesUsingShell(p));
    else if (name === 'page.js' && /<ViewerShell[ >]/.test(read(p))) out.push(p);
  }
  return out;
}

test('every page that uses the shell gets the frame it is meant to', () => {
  const all = Object.values(EXPECTED).flat().sort();
  assert.deepEqual(pagesUsingShell().sort(), all, 'a page was added or removed: say here which frame it takes');
  for (const [frame, files] of Object.entries(EXPECTED)) {
    for (const f of files) {
      const tag = read(f).match(/<ViewerShell([^>]*)>/)[1];
      const props = { variant: /variant="dark"/.test(tag) ? 'dark' : 'light', tabs: !/tabs=\{false\}/.test(tag) };
      assert.equal(frameOf(props), frame, `${f} is ${frameOf(props)}, expected ${frame}`);
    }
  }
});

test('the sidebar item lit for a path is one the sidebar has', () => {
  const sidebar = read('components/Sidebar.jsx');
  const cases = { '/discover': 'discover', '/search': 'discover', '/search?q=jazz': 'discover', '/u/ama': 'discover', '/live': 'live', '/artist/create': 'schedule', '/artist/schedule': 'schedule', '/artist/post-show/abc': 'schedule', '/artist/clips/new': 'schedule', '/artist/earnings': 'wallet', '/wallet': 'wallet', '/profile': 'profile', '/settings': 'settings', '/settings/direction': 'settings', '/settings/devices': 'settings', '/artist/insights': 'profile', '/notifications': 'notifications', '/dashboard/artist': 'dashboard' };
  for (const [path, key] of Object.entries(cases)) {
    assert.equal(sidebarKeyFor(path), key, path);
    assert.ok(sidebar.includes(`key: '${key}'`), `the sidebar has no "${key}" item`);
  }
  assert.equal(sidebarKeyFor('/liveness'), '', 'a prefix is a whole path segment');
  assert.equal(sidebarKeyFor('/somewhere-else'), '');
  assert.equal(sidebarKeyFor(undefined), '');
});

test('the shell: the live bar and sidebar round a framed screen, nothing round a bare one, the old frame for an immersive one', () => {
  const shell = read('components/viewer/ViewerShell.jsx');
  assert.match(shell, /import Navbar from '\.\.\/Navbar';/);
  assert.match(shell, /import Sidebar from '\.\.\/Sidebar';/);
  assert.match(shell, /frame === 'framed' \? \(/);
  assert.match(shell, /<Sidebar active=\{sidebarKeyFor\(path\)\} \/>/);
  assert.match(shell, /<main id="main" className="page-shell-main">\{screen\}<\/main>/);
  assert.match(shell, /className=\{`v-root v-live \$\{tone\} \$\{porcelain\} \$\{className\}`\} data-frame=\{frame\}/);
  // the immersive branch comes first and does not carry the live look
  const immersive = shell.slice(shell.indexOf("if (frame === 'immersive')"), shell.indexOf('const screen ='));
  assert.match(immersive, /className=\{`v-root v-dark \$\{className\}`\}/);
  assert.doesNotMatch(immersive, /v-live|Navbar|Sidebar/);
  // the banner is beside the live screen, not in it, and at the bottom edge
  const framed = shell.slice(shell.indexOf('const screen ='));
  assert.ok(framed.indexOf('<CookieBanner edge />') > framed.lastIndexOf('screen}'), 'the banner follows the screen');
  assert.doesNotMatch(shell.slice(shell.indexOf('const screen ='), shell.indexOf('return (', shell.indexOf('const screen ='))), /CookieBanner/);
});

test('an immersive screen rebuilt for the browser takes the live look and stays the whole window', () => {
  // Kit Check, 7 Dec. The others keep their own look until they are rebuilt.
  const shell = read('components/viewer/ViewerShell.jsx');
  assert.match(shell, /live = false \}\) \{/);
  const live = shell.slice(shell.indexOf("if (frame === 'immersive' && live)"), shell.indexOf("if (frame === 'immersive') {"));
  assert.match(live, /className=\{`v-root v-live v-dark \$\{className\}`\} data-frame="immersive"/);
  assert.doesNotMatch(live, /Navbar|Sidebar/);
  assert.ok(live.indexOf('<CookieBanner edge />') > live.indexOf('</div>'), 'the banner is beside the screen, not in it');
  const takes = (f) => /<ViewerShell[^>]* live[ >]/.test(read(f));
  assert.ok(takes('app/artist/kit-check/page.js'));
  for (const f of ['app/show/[id]/page.js', 'app/artist/console/[id]/page.js', 'app/artist/control/[id]/page.js']) assert.equal(takes(f), false, `${f} is not rebuilt yet`);
});

test('the tab bar is gone: no component, no styles, no space kept for it', () => {
  assert.equal(existsSync(new URL('../components/viewer/TabBar.jsx', import.meta.url)), false);
  assert.doesNotMatch(viewer, /\.v-tabbar|\.v-tab\b|\.v-tab-/);
  assert.match(viewer, /--tabbar-h: 0px;/);
  for (const f of readdirSync(new URL('../components/viewer/', import.meta.url))) assert.doesNotMatch(read(`components/viewer/${f}`), /from '\.\/TabBar'/, f);
});

test('the live look inside the app uses the same values as the public pages', () => {
  const tok = (css, name) => { const m = css.match(new RegExp(`--${name}: (#[0-9a-f]+);`)); assert.ok(m, name); return m[1]; };
  for (const [v, w] of [['v-ground', 'w-bg'], ['v-panel', 'w-panel'], ['v-text', 'w-text'], ['v-muted', 'w-muted'], ['v-teal', 'w-teal'], ['v-teal-soft', 'w-teal-soft'], ['v-on-teal', 'w-on-teal'], ['v-line', 'w-line']]) {
    assert.equal(tok(viewer, v), tok(site, w), `--${v} and --${w}`);
  }
  assert.match(viewer, /\.v-live \{[^}]*font-family: Arial, Helvetica, sans-serif;/);
  assert.match(viewer, /\.v-live\.v-light, \.v-live\.v-dark \{ background: var\(--v-ground\); color: var\(--v-text\);/);
  assert.match(viewer, /\.v-live \.v-btn-teal, \.v-live \.v-btn-ink \{ background: var\(--v-teal\); color: var\(--v-on-teal\); \}/);
  assert.match(viewer, /\.v-live \.v-card-light, \.v-live \.v-card-dark \{ background: var\(--v-panel\); border: 1px solid var\(--v-line\);/);
});

test('the live look reaches nothing outside a live screen', () => {
  // every rule written for the look hangs off .v-live or .v-shell, so the
  // show screen, the console, the controller, Kit Check, the cookie banner
  // and the phone screens drawn on the public pages are as they were
  const live = viewer.slice(viewer.indexOf('.v-live {'));
  const loose = [...live.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)].map((m) => m[1].trim()).filter((sel) => sel && !sel.split(/,(?![^()]*\))/).every((s) => /^\.(v-live|v-shell|v-tap|v-search|v-kit|v-mark|v-meter|v-switch)\b/.test(s.trim())));
  assert.deepEqual(loose, [], `rules that are not scoped: ${loose.join(' | ')}`);
  assert.doesNotMatch(live, /\.v-cookie/);
});

test('our own floors hold on these screens: 44px to tap, text at 14px or more', () => {
  assert.match(viewer, /\.v-live \.v-chip \{ height: var\(--touch\);/);   // was 36px
  assert.match(viewer, /--touch: 44px;/);
  assert.match(viewer, /\.v-tap::after, \.v-live \.v-link::after \{ content: ""; position: absolute; left: 50%; top: 50%; width: max\(100%, 46px\); height: max\(100%, 46px\);/);
  for (const m of viewer.slice(viewer.indexOf('.v-live {')).matchAll(/font-size: (\d+)px/g)) assert.ok(Number(m[1]) >= 11, `a ${m[1]}px size in the live look`);
  for (const sel of ['.v-live .v-btn', '.v-live .v-chip']) { const m = viewer.match(new RegExp(`${sel.replace(/\./g, '\\.')} \\{[^}]*font-size: (\\d+)px`)); assert.ok(m && Number(m[1]) >= 14, sel); }
});

test('no screen that takes the live look still paints a light surface of its own', () => {
  const files = ['components/viewer/Discover.jsx', 'components/viewer/LiveTab.jsx', 'components/viewer/SearchScreen.jsx', 'components/viewer/WalletScreen.jsx', 'components/viewer/PublicProfile.jsx', 'components/viewer/OnboardingScreen.jsx', 'components/artist/ArtistOnboardingScreen.jsx', 'components/artist/ClipEditorScreen.jsx', 'components/artist/DirectionSettingsScreen.jsx', 'components/artist/EarningsScreen.jsx', 'components/artist/InsightsScreen.jsx', 'components/artist/InviteAcceptScreen.jsx', 'components/artist/OwnerProfileScreen.jsx', 'components/artist/PostShowScreen.jsx', 'components/artist/ScheduleScreen.jsx'];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /background: 'rgba\(255, ?255, ?255, ?0?\.[5-9]\d*\)'/, `${f}: a near-white inline background`);
    assert.doesNotMatch(src, /rgba\(255, ?255, ?255, ?\.[5-9]\d*\)\)/, `${f}: a gradient ending in near-white`);
    assert.doesNotMatch(src, /background: 'rgba\(1, ?22, ?39, ?0\.0\d+\)'/, `${f}: an ink tint with no live value (use var(--v-tint, ...))`);
    assert.doesNotMatch(src, /loudentify-on-light/, `${f}: the logo drawn for a light page`);
    assert.doesNotMatch(src, /className="v-screen v-light"/, `${f}: a light ground inside the screen`);
  }
});

test('a fan\'s profile is drawn in the app\'s look, from what is real', () => {
  // components/FanProfile.jsx is the live site's light panel from the pilot.
  // /profile no longer uses it.
  const home = read('components/viewer/ProfileHome.jsx');
  assert.match(home, /import FanProfileScreen from '\.\/FanProfileScreen';/);
  assert.match(home, /return <FanProfileScreen \/>;/);
  assert.doesNotMatch(home, /from '\.\.\/FanProfile'/);
  const src = read('components/viewer/FanProfileScreen.jsx');
  // the same doors the artist's profile has, less the artist's own
  assert.match(src, /FAN_MENU = Object\.freeze\(\[\['\/wallet', 'Wallet'\], \['\/messages', 'Messages'\], \['\/notifications', 'Notifications'\], \['\/settings', 'Settings'\], \['\/help', 'Help and legal'\]\]\)/);
  assert.match(src, /auth\.signOut\(\)/);
  // real or absent: the follow count from the fan's own follows, the shows from the server, no invented numbers
  assert.match(src, /fetchFollowedArtistIds\(session\.user\.id\)/);
  assert.match(src, /api\('\/api\/viewer\/live\?filter=following', \{ accessToken: session\.access_token \}\)/);
  assert.doesNotMatch(src, />\s*(Shows watched|Reactions sent)/);
  // no colours of its own: it is styled by the classes the look restyles
  assert.doesNotMatch(src, /#[0-9a-fA-F]{6}|rgba\(/);
  for (const f of readdirSync(new URL('../components/viewer/', import.meta.url))) assert.doesNotMatch(read(`components/viewer/${f}`), /v-pilot-panel/, f);
  assert.doesNotMatch(viewer, /v-pilot-panel/);
});
