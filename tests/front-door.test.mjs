// Korey, 7 Dec: "I want to transfer the web browser look from
// https://loudentify.app/ to our staging look. So we copy the current
// look on loudentify.app to the staging web app. Every look and
// functionality."
//
// The first piece: the homepage, the navigation, the footer and early
// access. The live site is the `main` branch; it shares no history with
// staging, so the files were copied. These tests hold the copy to the
// original, and prove the two things staging adds (real shows on the
// homepage, and the legal links) and the one thing it tightens (the
// public counts are not worked out for every visitor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateSignup, isValidEmail, CONSENT_VERSION } from '../lib/waitlist.js';
import { liveCollection, HOME_LIVE_MAX } from '../lib/site/homeLive.js';
import { PUBLIC_COUNT_CACHE } from '../lib/cachePolicy.js';
import { GENRES } from '../lib/genres.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ── the look is the live site's ───────────────────────────────
// Fingerprints of the files as they are on `main` at 67c0893 (26 Nov).
// A change to one of these is a change to how the site looks or to what
// the waitlist accepts: if it is meant, bring the live site's new file
// across and update its line here in the same commit.
const FROM_LIVE = {
  'styles/streaming-home.module.css': '7e7f0bb628501103',
  'styles/PerformanceHero.module.css': '89ac58c9e18390eb',
  'styles/ExperienceCarousel.module.css': 'b30e92c1fd9eb97c',
  'styles/Footer.module.css': '7586c59927a5fb9e',
  'styles/Navbar.module.css': '443933a2d843f79a',
  'styles/MobileAppPreview.module.css': 'db49975a49bc94e3',
  'styles/Waitlist.module.css': '922cce0e55f42a99',
  'components/Navbar.jsx': '4faf3082f51090f8',
  'components/PerformanceHero.jsx': '251f682944b719a0',
  'components/MobileAppPreview.jsx': '30670aff5f2efdf7',
  'components/Waitlist.jsx': '037efc76e73a8e0f',
  // One character from the live site's: it imports './genres.js' by its full name, which is what lets this file test it.
  'lib/waitlist.js': 'd734025f04884dae',
  'app/api/waitlist/route.js': 'c27da5fcf6cc4b92',
};

test('the stylesheets and components that make the look are the live site\'s, byte for byte', () => {
  for (const [file, want] of Object.entries(FROM_LIVE)) {
    const got = createHash('sha256').update(readFileSync(new URL(`../${file}`, import.meta.url))).digest('hex').slice(0, 16);
    assert.equal(got, want, `${file} is no longer the live site's file`);
  }
});

test('early access is the live site\'s page, inside a main landmark it did not have', () => {
  const src = read('app/early-access/page.js');
  const page = src.slice(src.indexOf('export default function EarlyAccessPage'));
  const order = ['<Navbar />', '<main>', '<Waitlist />', '</main>', '<Footer />'];
  let at = -1;
  for (const piece of order) { const next = page.indexOf(piece); assert.ok(next > at, piece); at = next; }
  assert.equal((page.match(/<main[ >]/g) || []).length, 1, 'one main, not one inside another while the form loads');
});

test('the homepage has the live site\'s sections, in its order, with its words', () => {
  const page = read('app/page.js');
  const body = page.slice(page.indexOf('export default async function HomePage'));
  const order = ['<Navbar />', '<PerformanceHero', 'className={styles.manifesto}', 'id="discover"', '<Experience />', '<ArtistBanner />', '<MobileAppPreview />', '<BottomCTA />', '<Footer />'];
  let at = -1;
  for (const piece of order) { const next = body.indexOf(piece); assert.ok(next > at, `${piece} is there, after what comes before it on the live site`); at = next; }
  for (const words of ['The Live Experience', 'Find Your Sound', 'NOT JUST LIVE.', 'YOUR MUSIC.', 'YOUR RULES.', 'SOMETHING BIG', 'PREPARING FOR JANUARY 2027', 'Join as an Artist', 'Join the Waitlist']) assert.ok(page.includes(words), words);
  assert.match(page, /title: "Loudentify \| Live Music, Reimagined"/);
  // The old staging homepage is gone, not left beside it.
  assert.doesNotMatch(page, /components\/landing|LandingPage|w-section/);
  for (const gone of ['components/landing/LandingPage.jsx', 'components/landing/Mosaic.jsx', 'components/landing/landing.css']) assert.equal(existsSync(new URL(`../${gone}`, import.meta.url)), false, `${gone} was the old homepage`);
});

test('the navigation and the footer lead where the live site\'s do', () => {
  const nav = read('components/Navbar.jsx');
  for (const href of ['"/#discover"', '"/#experience"', '"/#artists"', '"/early-access"']) assert.ok(nav.includes(`href=${href}`), `nav ${href}`);
  assert.match(nav, /href=\{signedIn \? "\/dashboard" : "\/auth"\}/, 'Sign In, or Open Studio for someone signed in');
  const footer = read('components/Footer.jsx');
  for (const href of ['/#discover', '/#experience', '/early-access', '/auth/artist', '/auth/fan', '/privacy']) assert.ok(footer.includes(`href="${href}"`), `footer ${href}`);
  // What staging adds: its own pages. The navigation bar is the live
  // site's three links, so the footer is where each of these is found.
  for (const href of ['/whats-on', '/artists', '/fans', '/pricing', '/get-app', '/about', '/help', '/contact', '/legal/artist-agreement']) {
    assert.ok(footer.includes(`href="${href}"`), `footer ${href}`);
    assert.ok(existsSync(new URL(`../app${href}/page.js`, import.meta.url)), `${href} exists, so the link is not dead`);
  }
  // What staging adds: the terms a person agrees to are one click from every page.
  for (const href of ['/legal/terms', '/legal/community-guidelines', '/legal/cookies']) assert.ok(footer.includes(`href="${href}"`), `footer ${href}`);
  for (const page of ['app/legal/terms/page.js', 'app/legal/community-guidelines/page.js', 'app/legal/cookies/page.js', 'app/privacy/page.js', 'app/auth/page.js', 'app/dashboard/page.js', 'app/early-access/page.js']) assert.ok(existsSync(new URL(`../${page}`, import.meta.url)), `${page} exists, so the link is not dead`);
  const home = read('app/page.js');
  assert.ok(home.indexOf('<CookieBanner edge />') > home.indexOf('</main>'), 'and the cookie choice is asked on the page everybody lands on, outside the page\'s own styles so its buttons look like buttons');
});

// ── real shows on the homepage ────────────────────────────────
const NOW = Date.parse('2026-12-07T20:00:00Z');
const show = (o) => ({ id: 's1', title: 'Friday set', who: 'Ama K', genre: 'Afrobeats', derived_state: 'live', slated_at: '2026-12-07T19:30:00Z', cover_url: null, performance_mode: 'solo', viewers: 12, ...o });

test('with nothing on, the homepage has no extra row: it is the live site\'s page', () => {
  assert.equal(liveCollection([], { now: NOW }), null);
  assert.equal(liveCollection(null, { now: NOW }), null);
  assert.equal(liveCollection([{ title: 'no id' }], { now: NOW }), null);
  const page = read('app/page.js');
  assert.match(page, /\{onNow \? <ExperienceCarousel collection=\{onNow\} index=\{0\} variant="live" \/> : null\}/);
});

test('shows that are on lead the Discover section, live ones first, each going to the show', () => {
  const c = liveCollection([
    show({ id: 'soon', derived_state: 'scheduled', slated_at: '2026-12-07T20:25:00Z', who: 'Kofi', title: 'Late one', viewers: undefined }),
    show({ id: 'live', cover_url: 'https://x.example/covers/a.webp?v=2' }),
    show({ id: 'vs', performance_mode: 'versus', who: 'Ama K vs Kofi', title: '', cover_url: 'https://x.example/covers/loop.mp4' }),
  ], { now: NOW });
  assert.equal(c.title, 'Live Right Now');
  assert.deepEqual(c.items.map((i) => i.key), ['live', 'vs', 'soon'], 'live first, then what is coming');
  assert.deepEqual(c.items.map((i) => i.href), ['/show/live', '/show/vs', '/s/soon'], 'a live card opens the show; one that has not started opens its page');
  assert.deepEqual(c.items.map((i) => i.tag), ['LIVE', 'LIVE', 'IN 25 MIN']);
  assert.deepEqual(c.items.map((i) => i.state), ['live', 'live', 'soon']);
  assert.equal(c.items[0].image, 'https://x.example/covers/a.webp?v=2', 'a picture cover is shown');
  assert.equal(c.items[1].image, null, 'a video cover is not played on the homepage');
  assert.equal(c.items[0].title, 'Ama K');
  assert.equal(c.items[0].category, 'FRIDAY SET · AFROBEATS');
  assert.equal(c.items[0].viewers, 12);
  assert.equal(c.items[2].viewers, null);
  assert.equal(c.items[2].cta, 'See the show');
  assert.match(c.items[2].label, /Kofi, starts in 25 minutes/);
  assert.deepEqual(c.footer, { href: '/whats-on', label: 'See everything that is on' });
});

test('with only shows that have not started, the row says so; and it is a row, not the whole schedule', () => {
  const soon = liveCollection([show({ derived_state: 'scheduled', slated_at: '2026-12-07T19:59:00Z' })], { now: NOW });
  assert.equal(soon.title, 'Starting Soon');
  assert.equal(soon.items[0].tag, 'STARTING');
  const many = liveCollection(Array.from({ length: 30 }, (_, i) => show({ id: `s${i}` })), { now: NOW });
  assert.equal(many.items.length, HOME_LIVE_MAX);
});

test('the homepage is never held up or broken by the schedule, and is not rebuilt for every visitor', () => {
  const page = read('app/page.js');
  assert.match(page, /export const revalidate = 60;/);
  const fn = page.slice(page.indexOf('export default async function HomePage'));
  assert.ok(fn.indexOf('try {') < fn.indexOf('publicSchedule(') && fn.indexOf('catch { onNow = null; }') > 0, 'a schedule that cannot be read leaves the live site\'s page');
});

test('the carousel is the live site\'s unless it is showing real shows', () => {
  const c = read('components/ExperienceCarousel.jsx');
  assert.match(c, /href=\{item\.href \|\| '\/early-access'\}/, 'the live site\'s cards still go to early access');
  assert.match(c, /\{item\.cta \|\| 'Get early access'\}/);
  assert.match(c, /collection\.footer \|\| \{ href: '\/early-access', label: 'Join the first wave' \}/);
  assert.match(c, /collection\.eyebrow \|\| \(genres \? '02 \/ FIND YOUR FREQUENCY' : '01 \/ MORE THAN A STREAM'\)/);
  assert.match(c, /data-testid=\{real \? 'live-card' : undefined\}/);
});

// ── early access ──────────────────────────────────────────────
const signup = (o) => ({ role: 'artist', email: ' Ama@Example.com ', name: ' Ama K ', city: 'Leeds', genre: GENRES[0], ageConfirmed: true, consent: true, consentVersion: CONSENT_VERSION, ...o });

test('a sign-up is stored as the server builds it, never as it was sent', () => {
  const a = validateSignup(signup({ extra: 'ignored', source: 'spoofed', consent_at: '1999-01-01' }));
  assert.equal(a.ok, true);
  assert.deepEqual(Object.keys(a.row).sort(), ['city', 'consent', 'consent_at', 'consent_version', 'email', 'genre', 'name', 'role', 'source']);
  assert.equal(a.row.email, 'ama@example.com');
  assert.equal(a.row.name, 'Ama K');
  assert.equal(a.row.source, 'landing');
  assert.notEqual(a.row.consent_at, '1999-01-01');
  const v = validateSignup(signup({ role: 'viewer', city: 'ignored', genre: 'ignored' }));
  assert.equal(v.ok, true);
  assert.equal(v.row.city, null);
  assert.equal(v.row.genre, null);
});

test('nobody joins without agreeing, without being 18, or with something that is not an address', () => {
  for (const [bad, why] of [
    [{ consent: false }, /agree/], [{ consent: 'true' }, /agree/], [{ ageConfirmed: false }, /18/], [{ email: 'not-an-address' }, /email/],
    [{ role: 'promoter' }, /artist or viewer/], [{ name: '' }, /name/], [{ name: 'x'.repeat(121) }, /name/], [{ genre: 'Polka' }, /genre/], [{ city: '' }, /city/],
    [{ consentVersion: 'an-older-wording' }, /refresh/],
  ]) {
    const r = validateSignup(signup(bad));
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.match(r.error, why);
  }
  for (const junk of [null, [], 'x', 7]) assert.equal(validateSignup(junk).ok, false);
  assert.equal(isValidEmail('a@b.co'), true);
  assert.equal(isValidEmail(`${'a'.repeat(250)}@b.co`), false);
});

test('the sign-up route is guarded in layers and tells a stranger nothing about who is on the list', () => {
  const src = read('app/api/waitlist/route.js');
  assert.match(src, /rateLimit\(clientKey\(request, 'waitlist'\)/);
  assert.match(src, /payload\.company\.trim\(\) !== ''/, 'the honeypot');
  assert.match(src, /elapsed < MIN_FILL_MS/, 'too fast to be a person');
  assert.match(src, /validateSignup\(payload\)/);
  assert.match(src, /insert\(result\.row\)/, 'the row the validator built, not the request body');
  assert.match(src, /error\.code === '23505'\) return NextResponse\.json\(\{ ok: true \}\)/, 'already on the list is answered like a first time');
});

test('the public counts are three numbers, worked out at most once in fifteen seconds', () => {
  const src = read('app/api/waitlist/count/route.js');
  assert.equal((src.match(/select\('id', \{ count: 'exact', head: true \}\)/g) || []).length, 2, 'counts only: no row leaves the database');
  assert.doesNotMatch(src, /select\('(\*|[^']*(email|name|city))/);
  assert.match(src, /'Cache-Control': PUBLIC_COUNT_CACHE/);
  assert.match(PUBLIC_COUNT_CACHE, /^public, s-maxage=15, /);
  // A failed answer is never kept: the next visitor asks again.
  assert.equal((src.match(/'Cache-Control': 'no-store'/g) || []).length, 2);
  assert.match(src, /rateLimit\(/);
});

test('the waitlist table can be reached by the server alone, and can be taken away again', () => {
  const up = read('supabase/migrations/20261207100000_waitlist_signups.sql');
  assert.match(up, /alter table public\.waitlist_signups enable row level security;/);
  assert.doesNotMatch(up.replace(/^\s*--.*$/gm, ''), /create policy/i, 'no policy: nothing a browser holds can read a name or an email');
  assert.match(up, /revoke all on public\.waitlist_signups from anon, authenticated;/);
  assert.match(up, /create unique index if not exists waitlist_signups_email_role_uidx\s+on public\.waitlist_signups \(lower\(email\), role\);/);
  assert.match(up, /check \(consent = true\)/);
  assert.match(up, /insert into schema_data_classification/);
  assert.match(up, /notify pgrst, 'reload schema';\s*$/);
  const down = read('supabase/rollbacks/20261207100000_waitlist_signups.sql');
  assert.match(down, /drop table if exists public\.waitlist_signups;/);
  assert.match(down, /delete from schema_data_classification where table_name = 'waitlist_signups';/);
  assert.ok(existsSync(new URL('../supabase/tests/waitlist_access.sql', import.meta.url)), 'with permission tests for every role');
});
