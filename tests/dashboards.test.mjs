// Korey, 7 Dec: "copy the current look on loudentify.app to the staging
// web app. Every look and functionality."
//
// The second piece, second half: the dashboards behind "Open Studio".
// The layout, words and stylesheet are the live site's. What they show
// and where they lead is staging's: an artist's shows come from the
// server, a fan's front row is the shows of the artists they follow, and
// no link goes to a pilot page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { STAGING_FOR, KIT_CHECK, SCHEDULE, BOOK_A_SHOW, onStaging, artistShowHref, upcomingOwnShows, fanRows } from '../lib/dashboardLinks.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Fingerprints of the files as they are on `main` at 67c0893.
const FROM_LIVE = {
  'styles/AccountDashboard.module.css': '3a1da5daa97f67cf',
  'components/RequireAuth.jsx': 'd4081dfdf7fdeac1',
  'lib/unreadCount.js': 'ce9e18fb7769bfce',
  'app/dashboard/page.js': '97d9741175bebb7f',
  'app/dashboard/artist/page.js': 'f74171eef61a1cb8',
  'app/dashboard/fan/page.js': '5501100d562f124f',
};

test('the dashboard stylesheet, its pages and the sign-in guard are the live site\'s, byte for byte', () => {
  for (const [file, want] of Object.entries(FROM_LIVE)) {
    const got = createHash('sha256').update(readFileSync(new URL(`../${file}`, import.meta.url))).digest('hex').slice(0, 16);
    assert.equal(got, want, `${file} is no longer the live site's file`);
  }
});

test('the dashboards keep the live site\'s words and sections', () => {
  const dash = read('components/AccountDashboard.jsx');
  for (const words of ['DASHBOARD', 'Welcome back, ', 'Your artist profile', 'Your recorded shows', 'Get stage ready', 'Find your next favourite', 'Your fan profile', 'Stay in the loop', 'Your account, your way.']) assert.ok(dash.includes(words), words);
  assert.match(dash, /<PageShell active="dashboard" showNavbar>/, 'under the live site\'s navigation');
  const artist = read('components/ArtistWorkspace.jsx');
  for (const words of ['YOUR FIRST STEPS', 'Get ready for your stage.', 'Make your profile yours', 'Introduce your sound', 'Camera. Sound. Ready.', 'ON YOUR CALENDAR', 'Your next performance.', 'Your stage is ready when you are.']) assert.ok(artist.includes(words), words);
  const fan = read('components/FanWorkspace.jsx');
  for (const words of ['YOUR MUSIC', 'Your front row.', 'WATCH LIVE', 'VIEW SHOW', 'Your front row is waiting.', 'Nothing scheduled from your artists yet.']) assert.ok(fan.includes(words), words);
});

test('which dashboard a person gets comes from their profile, never from the address', () => {
  const dash = read('components/AccountDashboard.jsx');
  assert.match(dash, /const result = await ensureProfile\(session\.user\);/);
  assert.match(dash, /if \(role !== accountRole\) \{\s*router\.replace\(`\/dashboard\/\$\{role\}`\);/, 'a fan who opens the artist\'s address is sent to their own');
  assert.match(dash, /<RequireAuth signInPath=\{signInPath\}>/, 'and a guest is sent to sign in');
});

test('an artist\'s shows are asked of the server, not read from the table by the browser', () => {
  const artist = read('components/ArtistWorkspace.jsx');
  assert.match(artist, /api\('\/api\/artist\/shows', \{ accessToken \}\)/);
  assert.doesNotMatch(artist, /getSupabase|\.from\('shows'\)/);
  assert.doesNotMatch(artist.replace(/^\/\/.*$/gm, ''), /YouTube/, 'and there is no YouTube card while YouTube is switched off');
  const fan = read('components/FanWorkspace.jsx');
  assert.match(fan, /api\('\/api\/viewer\/live\?filter=following'/);
  assert.doesNotMatch(fan, /syncFanShowNotifications|discoveryFeed/, 'reminders are the server\'s job here');
});

test('no dashboard link goes to a pilot page', () => {
  assert.deepEqual(STAGING_FOR, { '/kit-check': '/artist/kit-check', '/schedule': '/artist/schedule' });
  assert.equal(KIT_CHECK, '/artist/kit-check'); assert.equal(SCHEDULE, '/artist/schedule'); assert.equal(BOOK_A_SHOW, '/artist/create');
  assert.equal(onStaging('/kit-check'), '/artist/kit-check');
  assert.equal(onStaging('/settings'), '/settings', 'a page that is the same on both is left alone');
  for (const file of ['components/AccountDashboard.jsx', 'components/ArtistWorkspace.jsx', 'components/FanWorkspace.jsx', 'components/Sidebar.jsx']) {
    const hrefs = [...read(file).matchAll(/href[=:]\s*\{?['"`](\/[^'"`]*)['"`]/g)].map((m) => m[1]);
    for (const h of hrefs) assert.doesNotMatch(h, /^\/(kit-check|schedule|pilot)(\/|\?|$)/, `${file} links to ${h}`);
  }
  assert.match(read('components/Sidebar.jsx'), /href: SCHEDULE, Icon: CalendarBlank/);
});

const NOW = Date.parse('2026-12-07T12:00:00Z');
const own = (o) => ({ id: 'a', state: 'scheduled', slated_at: '2026-12-07T18:00:00Z', duration_minutes: 60, ...o });

test('the artist\'s calendar is what is on or still to come, soonest first', () => {
  const rows = [
    own({ id: 'later', slated_at: '2026-12-09T18:00:00Z' }),
    own({ id: 'ended', state: 'ended', actual_ended_at: '2026-12-06T20:00:00Z', slated_at: '2026-12-06T19:00:00Z' }),
    own({ id: 'cancelled', cancelled_at: '2026-12-01T00:00:00Z' }),
    own({ id: 'missed', slated_at: '2026-12-05T18:00:00Z' }),
    own({ id: 'on-now', state: 'live', actual_started_at: '2026-12-06T22:00:00Z', slated_at: '2026-12-06T22:00:00Z' }),
    own({ id: 'tonight' }),
  ];
  assert.deepEqual(upcomingOwnShows(rows, { now: NOW }).map((s) => s.id), ['on-now', 'tonight', 'later'], 'a show that was started is on until it is ended, however long ago it was booked for');
  assert.equal(upcomingOwnShows(Array.from({ length: 9 }, (_, i) => own({ id: `s${i}` })), { now: NOW }).length, 5);
  assert.deepEqual(upcomingOwnShows(null, { now: NOW }), []);
  assert.equal(artistShowHref({ id: 'abc' }), '/artist/console/abc', 'a show on the calendar opens that show');
  assert.equal(artistShowHref(null), '/artist/schedule');
});

test('the fan\'s front row is their artists\' shows, live ones first, each opening the show on Loudentify', () => {
  const feed = {
    liveNow: [{ id: 'l1', title: 'Friday set', performance_mode: 'solo', artist: { display_name: 'Ama K' } }],
    soon: [{ id: 's1', title: '', performance_mode: 'versus', artist: { display_name: 'Ama K' }, artist_b: { display_name: 'Kofi' }, slated_at: '2026-12-07T20:00:00Z' }],
    upcoming: Array.from({ length: 6 }, (_, i) => ({ id: `u${i}`, title: `Show ${i}`, artist: { display_name: 'Ama K' }, slated_at: '2026-12-10T20:00:00Z' })),
  };
  const rows = fanRows(feed);
  assert.deepEqual(rows.live.map((r) => [r.id, r.href, r.title]), [['l1', '/show/l1', 'Friday set']]);
  assert.match(rows.live[0].subtitle, /Ama K · live now/);
  assert.equal(rows.upcoming.length, 4);
  assert.deepEqual([rows.upcoming[0].id, rows.upcoming[0].href, rows.upcoming[0].title], ['s1', '/s/s1', 'Ama K vs Kofi'], 'a show with no title is named for who is in it');
  assert.deepEqual(fanRows(null), { live: [], upcoming: [] }, 'a feed that could not be read is an empty front row, not a broken page');
});

test('the shell puts the live site\'s navigation over the dashboards, and nowhere else by default', () => {
  const shell = read('components/PageShell.jsx');
  assert.match(shell, /showNavbar = false/);
  assert.match(shell, /\{showNavbar && <Navbar \/>\}/);
  assert.match(shell, /active !== 'dashboard' && <OnboardingNudge \/>/, 'the dashboard is its own nudge');
  assert.match(read('components/reactions.css'), /\.page-shell--with-navbar \.sidebar \{\s*top: 76px;/);
});
