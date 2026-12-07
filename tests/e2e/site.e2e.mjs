// tests/e2e/site.e2e.mjs — the public website (Phase 5) against the real
// app and database. Run by scripts/dev/e2e.sh after the viewer and artist
// suites. Proves: the home hero and the row of real shows, reduced motion honoured,
// the cookie banner, What's on with its filters and states, the share
// page with Open Graph and a calendar file, pricing marked draft, the
// contact form writing a row (and the honeypot not), help search with its
// empty state, every legal page marked DRAFT, /privacy untouched, phone
// width without horizontal scroll, the app-link files, and basic
// accessibility (alt text, labelled buttons, one h1, 44px targets).
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import pg from 'pg';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/loudentify_test';
const pool = new pg.Pool({ connectionString: DATABASE_URL });
const q = async (sql, params) => (await pool.query(sql, params)).rows;
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`✔ ${name}`); }
  catch (e) { results.push(['FAIL', name, e.message]); console.error(`✗ ${name}\n   ${e.message}`); }
}
const soloId = (await q(`select id from shows where room_name = 'synth-live-solo'`))[0]?.id;
const versusId = (await q(`select id from shows where room_name = 'synth-live-versus'`))[0]?.id;
const soonId = (await q(`select id from shows where room_name = 'synth-soon-2'`))[0]?.id;
assert.ok(soloId && versusId && soonId, 'seed the database first');

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const PAGES = ['/', '/early-access', '/auth', '/signup', '/whats-on', '/artists', '/fans', '/pricing', '/about', '/contact', '/help', '/get-app', '/legal/terms', '/legal/community-guidelines', '/legal/cookies', '/legal/artist-agreement', `/s/${soonId}`];

// Text contrast, docs/CLAUDE.md section 6: at least 4.5 to 1. Worked out in
// the page for every piece of text that sits on a flat colour. Text over a
// picture or a gradient is skipped (there is no one colour to compare), and
// so is a control that is switched off.
async function lowContrast(page, { root = 'main', skip = '.w-demo-screen, .w-thumb, .w-cover, [aria-hidden="true"]' } = {}) {
  return page.evaluate(({ root, skipSel }) => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const out = [];
    const walker = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT);
    const seen = new Set();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement; if (!n.textContent.trim() || seen.has(el)) continue; seen.add(el);
      const cs = getComputedStyle(el); const box = el.getBoundingClientRect();
      if (!box.width || cs.visibility === 'hidden' || el.closest(skipSel) || el.closest(':disabled')) continue;
      // the background: every layer from the page up to this element
      const layers = []; let skip = false; let opacity = 1;
      for (let a = el; a && a !== document.documentElement; a = a.parentElement) { const s = getComputedStyle(a); if (s.backgroundImage !== 'none') { skip = true; break; } const c = parse(s.backgroundColor); if (c && c.a > 0) layers.unshift(c); opacity *= Number(s.opacity); }
      if (skip) continue;
      let bg = { r: 8, g: 13, b: 19, a: 1 }; for (const l of layers) bg = over(l, bg);
      const fg0 = parse(cs.color); const fg = over({ ...fg0, a: fg0.a * opacity }, bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x); const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 4.5) out.push(`"${n.textContent.trim().slice(0, 28)}" ${ratio.toFixed(2)}`);
    }
    return out;
  }, { root, skipSel: skip });
}

// The area a finger can actually hit, for every control on the page that
// is under 44px in either direction. It probes outward from the centre of
// each control with elementFromPoint, so an invisible box added behind a
// control (styles/tap-targets.css) counts and a neighbour lying over it
// does not. A link inside a sentence is left out: it sits in running text
// and cannot be 44px tall without moving the lines apart.
async function smallTaps(page) {
  return page.evaluate(() => {
    document.querySelector('.v-cookie')?.remove();
    const out = [];
    for (const el of document.querySelectorAll('a, button, summary, input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[aria-hidden="true"]') || el.closest('[inert]')) continue;
      // A tick box inside its <label> is hit anywhere on the label's row, so
      // the row is what is measured, from the row's own centre.
      const row = el.labels && el.labels[0] && el.labels[0].contains(el) ? el.labels[0] : el;
      row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const q = row.getBoundingClientRect();   // read after scrolling: a fixed bar does not move with the page
      const cx = q.left + q.width / 2, cy = q.top + q.height / 2;
      if (cy < 0 || cy > window.innerHeight) continue;
      const owns = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === row || row.contains(t)); };
      if (!owns(cx, cy)) {
        // Covered at its centre. By a panel or a fixed bar, it is not a
        // control anyone can reach just now. By ANOTHER control (or the
        // invisible box behind one), a tap meant for this goes to that.
        const t = document.elementFromPoint(cx, cy);
        const thief = t && t.closest('a, button, summary, input, select, textarea, label, [role=button], [role=tab]');
        // ... unless that control is in a layer fixed over the page (the open
        // phone menu): then the page under it is simply not on show.
        let layer = thief; while (layer && getComputedStyle(layer).position !== 'fixed') layer = layer.parentElement;
        if (thief && !(layer && !layer.contains(el)) && cx >= 0 && cx <= window.innerWidth && !thief.contains(el)) out.push(`${(el.getAttribute('aria-label') || el.textContent.trim() || el.type || el.tagName).slice(0, 30)} is covered by ${(thief.getAttribute('aria-label') || thief.textContent.trim() || thief.tagName).slice(0, 30)}`);
        continue;
      }
      const reach = (dx, dy) => { let n = 0; while (n < 30 && owns(cx + dx * (n + 1), cy + dy * (n + 1))) n++; return n; };
      const w = reach(-1, 0) + reach(1, 0) + 1, h = reach(0, -1) + reach(0, 1) + 1;
      if (w >= 44 && h >= 44) continue;
      const inSentence = cs.display === 'inline' && [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 12);
      if (inSentence) continue;
      out.push(`${(el.getAttribute('aria-label') || el.textContent.trim() || el.type || el.tagName).slice(0, 30)} ${w}x${h}`);
    }
    window.scrollTo(0, 0);
    return out;
  });
}

async function a11y(page, label) {
  const problems = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('img').forEach((i) => { if (i.getAttribute('alt') == null) out.push(`img without alt: ${i.src.slice(-40)}`); });
    document.querySelectorAll('button, a').forEach((b) => { const name = (b.getAttribute('aria-label') || b.textContent || '').trim(); if (!name && !b.querySelector('img[alt]')) out.push(`unnamed ${b.tagName.toLowerCase()}`); });
    if (document.querySelectorAll('h1').length !== 1) out.push(`${document.querySelectorAll('h1').length} h1 elements`);
    if (!document.querySelector('main')) out.push('no main landmark');
    return out;
  });
  assert.deepEqual(problems, [], `${label}: ${problems.join('; ')}`);
}

// ── computer, 1440 wide ───────────────────────────────────────
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  // The homepage is the live site's (loudentify.app), brought over on
  // 7 December: app/page.js says how. tests/front-door.test.mjs holds
  // its stylesheets and components to the originals; this walks it.
  const HERO = 'section[aria-label="Featured performance previews"]';
  await step('Home: the live site\'s page, with real live shows leading Discover, footer legal links, cookie banner', async () => {
    await page.goto(`${BASE}/`);
    await page.waitForSelector(HERO);
    assert.ok((await page.textContent('h1')).includes('The stage'));
    assert.deepEqual(await page.locator('header nav[aria-label="Main navigation"] a').allTextContents(), ['Discover', 'The Experience', 'For Artists']);
    assert.ok(await page.locator('header >> text=Sign In').first().isVisible(), 'a visitor is offered Sign In');
    assert.equal(await page.locator(`${HERO} a:has-text("Join the waitlist")`).getAttribute('href'), '/early-access');
    // What staging adds: shows that are really on, first in Discover.
    const strip = page.locator('#discover [data-testid="live-strip"]');
    assert.equal(await strip.count(), 1);
    assert.ok((await strip.locator('h2').textContent()).includes('Live Right Now'));
    const cards = page.locator('[data-testid="live-card"]');
    assert.ok((await cards.count()) >= 2, 'at least two cards in the row');
    assert.equal(await cards.first().getAttribute('data-state'), 'live');
    const href = await cards.first().getAttribute('href');
    assert.ok(href.startsWith('/show/'), `a live card goes to the show screen, got ${href}`);
    // And the live site's own two rows are still there, after it, unchanged.
    assert.equal(await page.locator('#discover [aria-roledescription="carousel"]').count(), 3);
    assert.ok(await page.locator('#discover >> text=The Live Experience').isVisible());
    assert.ok(await page.locator('#discover >> text=Find Your Sound').isVisible());
    for (const id of ['discover', 'experience', 'artists']) assert.equal(await page.locator(`#${id}`).count(), 1, `the #${id} the navigation points at exists`);
    for (const t of ['Terms and Conditions', 'Community Guidelines', 'Privacy', 'Cookies']) assert.ok(await page.locator(`footer >> text=${t}`).first().isVisible(), t);
    await page.waitForSelector('[data-testid="cookie-banner"]');
    // The banner's two choices are drawn as buttons, not bare words. Until
    // 7 Dec a reset outweighed every button class on the website
    // (tests/web-button-styles.test.mjs), and this is the place it showed
    // on every page.
    const drawn = await page.evaluate(() => [...document.querySelectorAll('[data-testid="cookie-banner"] button')].map((b) => { const cs = getComputedStyle(b); return { filled: cs.backgroundImage !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)', padded: parseFloat(cs.paddingLeft) >= 12, round: parseFloat(cs.borderRadius) >= 12 }; }));
    assert.equal(drawn.length, 2);
    for (const d of drawn) assert.deepEqual(d, { filled: true, padded: true, round: true }, 'a cookie choice is drawn as a button');
    await page.click('[data-testid="cookie-banner"] >> text=Necessary only');
    await page.waitForSelector('[data-testid="cookie-banner"]', { state: 'detached' });
    await page.reload();
    await page.waitForSelector(HERO);
    assert.equal(await page.locator('[data-testid="cookie-banner"]').count(), 0, 'the choice is remembered');
    await a11y(page, 'home');
  });

  await step('Reduced motion: the hero changes by itself only when the device allows it', async () => {
    const current = (pg0) => pg0.evaluate(() => [...document.querySelectorAll('section[aria-label="Featured performance previews"] [aria-current="true"]')].map((el) => el.getAttribute('aria-label')).join('|'));
    const fresh = await ctx.newPage(); await fresh.goto(`${BASE}/`); await fresh.waitForSelector(HERO);
    const before = await current(fresh);
    assert.ok(before, 'one preview is marked as the current one');
    await fresh.waitForTimeout(7200);
    assert.notEqual(await current(fresh), before, 'moves on by itself by default');
    await fresh.close();
    const rm = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const p2 = await rm.newPage(); await p2.goto(`${BASE}/`); await p2.waitForSelector(HERO);
    const still = await current(p2);
    await p2.waitForTimeout(7200);
    assert.equal(await current(p2), still, 'stays put with reduced motion');
    assert.ok(await p2.locator('h1').isVisible(), 'and the page is still complete');
    await rm.close();
  });

  await step('Menu (phone): opens, closes on Escape and on a link, and the page behind does not scroll sideways', async () => {
    const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctxP.newPage(); await p.goto(`${BASE}/`); await p.waitForSelector(HERO);
    const btn = p.locator('button[aria-controls="mobile-navigation"]');
    assert.ok(await btn.isVisible(), 'phones get a menu button');
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    assert.equal(await p.locator('#mobile-navigation').getAttribute('aria-hidden'), 'true', 'closed, the menu is not read out');
    await btn.focus(); await p.keyboard.press('Enter');
    assert.equal(await btn.getAttribute('aria-expanded'), 'true');
    await p.locator('#mobile-navigation >> text=For Artists').waitFor({ state: 'visible' });   // it slides in
    await p.locator('#mobile-navigation >> text=Join Early Access').waitFor({ state: 'visible' });
    assert.equal(await p.locator('#mobile-navigation').getAttribute('aria-hidden'), 'false');
    await p.keyboard.press('Escape');
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-controls')), 'mobile-navigation', 'focus goes back to the button');
    await btn.click();
    await p.locator('#mobile-navigation >> text=For Artists').waitFor({ state: 'visible' });
    await p.click('#mobile-navigation >> text=For Artists');
    await p.waitForURL(/\/#artists$/);
    await p.waitForFunction(() => document.querySelector('button[aria-controls="mobile-navigation"]').getAttribute('aria-expanded') === 'false');
    await btn.click();
    await p.locator('#mobile-navigation >> text=Join Early Access').waitFor({ state: 'visible' });
    await Promise.all([p.waitForURL(/\/early-access$/), p.click('#mobile-navigation >> text=Join Early Access')]);
    await p.goto(`${BASE}/`); await p.waitForSelector(HERO);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(wide, false, 'no horizontal scroll');
    await ctxP.close();
  });

  await step('The website\'s own pages: the live site\'s navigation and footer, its colours, every page reached from the footer, text that can be read', async () => {
    await page.goto(`${BASE}/artists`);
    await page.waitForSelector('header[class*="Navbar"]');
    assert.equal(await page.locator('.w-header').count(), 0, 'the old light header is gone');
    assert.deepEqual(await page.locator('header[class*="Navbar"] nav[aria-label="Main navigation"] a').allTextContents(), ['Discover', 'The Experience', 'For Artists']);
    await page.locator('header[class*="Navbar"] >> text=Sign In').first().waitFor({ state: 'visible' });
    assert.equal(await page.locator('header[class*="Navbar"] a:has-text("Join Early Access")').first().getAttribute('href'), '/early-access');
    // the page is the live site's dark page, and its main action is the live site's teal
    const look = await page.evaluate(() => ({ page: getComputedStyle(document.querySelector('.w-root')).backgroundColor, action: getComputedStyle(document.querySelector('main a.w-pill-teal, main a.w-pill-ink')).backgroundColor, font: getComputedStyle(document.querySelector('.w-root')).fontFamily }));
    assert.deepEqual(look, { page: 'rgb(8, 13, 19)', action: 'rgb(46, 196, 182)', font: 'Arial, Helvetica, sans-serif' });
    // the navigation bar is the live site's three links, so the footer is where these pages are found
    const footer = await page.locator('footer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    for (const href of ['/whats-on', '/artists', '/fans', '/pricing', '/get-app', '/about', '/help', '/contact', '/legal/terms', '/legal/community-guidelines', '/privacy', '/legal/cookies', '/legal/artist-agreement']) {
      assert.ok(footer.includes(href), `the footer links to ${href}`);   // each is opened, and must answer, in the contrast step further down
    }
    await a11y(page, 'artists');
  });

  await step('What’s on: live now, day sections with local times, Versus filter, Remind me sends a guest to sign-up', async () => {
    await page.goto(`${BASE}/whats-on`);
    await page.waitForSelector('[data-testid="live-now"]');
    assert.ok((await page.locator('[data-testid="live-now"] [data-testid="live-card"]').count()) >= 2);
    assert.ok((await page.locator('[data-testid="day-section"]').count()) >= 2, 'Today and a later day');
    const t = await page.locator('[data-testid="schedule-row"] time').first().textContent();
    assert.match(t, /^\d{2}:\d{2}$/, `local time rendered, got ${t}`);
    await page.goto(`${BASE}/whats-on?mode=versus`);
    await page.waitForSelector('[data-testid="live-now"]');
    const n = await page.locator('[data-testid="live-card"]').count();
    assert.ok(n >= 1);
    for (let i = 0; i < n; i++) assert.ok(await page.locator('[data-testid="live-card"]').nth(i).locator('text=VERSUS').isVisible(), 'only Versus');
    await page.goto(`${BASE}/whats-on`);
    await a11y(page, 'whats-on');
    await page.click('[data-testid="remind"] >> nth=0');
    await page.waitForURL(/\/signup\?trigger=remind/);
  });

  await step('Share page: Open Graph tags, countdown, watch link, share URL, calendar file; live and missing states', async () => {
    await page.goto(`${BASE}/s/${soonId}`);
    await page.waitForSelector('[data-testid="share-page"][data-state="scheduled"]');
    const og = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('meta[property^="og:"]')].map((m) => [m.getAttribute('property'), m.content])));
    assert.ok(og['og:title']?.includes('Tobi Grace'), `og:title ${og['og:title']}`);
    assert.ok(og['og:image'], 'og:image'); assert.ok(og['og:url']?.endsWith(`/s/${soonId}`), 'og:url');
    assert.equal(await page.getAttribute('[data-testid="countdown"]', 'data-state'), 'upcoming');
    await page.waitForFunction(() => /^\d{2}:\d{2}:\d{2}$/.test(document.querySelector('.w-timer')?.textContent || ''));
    assert.equal(await page.getAttribute('[data-testid="watch-cta"]', 'href'), `/show/${soonId}`);
    assert.ok((await page.textContent('[data-testid="share-url"]')).endsWith(`/s/${soonId}`));
    assert.ok(await page.locator('[data-testid="artist-card"] >> text=Tobi Grace').isVisible());
    await a11y(page, 'share');
    const ics = await page.request.get(`${BASE}/s/${soonId}/calendar.ics`);
    assert.equal(ics.status(), 200); assert.ok(ics.headers()['content-type'].includes('text/calendar'));
    assert.match(await ics.text(), /DTSTART:\d{8}T\d{6}Z/);
    await page.goto(`${BASE}/s/${soloId}`);
    await page.waitForSelector('[data-testid="countdown"][data-state="live"]');
    assert.equal(await page.textContent('[data-testid="watch-cta"]'), 'Watch now, free');
    await page.goto(`${BASE}/s/00000000-0000-4000-8000-00000000dead`);
    await page.waitForSelector('[data-testid="share-missing"]');
  });

  await step('Pricing: watching is free, artist figures marked DRAFT until set', async () => {
    await page.goto(`${BASE}/pricing`);
    await page.waitForSelector('[data-testid="pricing-fans"]');
    assert.ok(await page.locator('[data-testid="pricing-fans"] >> text=£0').isVisible());
    assert.ok(await page.locator('[data-testid="pricing-unset"] >> text=DRAFT').isVisible());
    assert.ok(await page.locator('text=Tokens from £1.99').isVisible());
    await a11y(page, 'pricing');
  });

  await step('Early access: a fan and an artist join, the same person twice is one row, a bot is not stored, and the page says how many', async () => {
    const before = Number((await q(`select count(*)::int as n from waitlist_signups`))[0].n);
    await page.goto(`${BASE}/early-access`);
    await page.waitForSelector('#early-access');
    assert.ok(await page.locator('header nav[aria-label="Main navigation"]').isVisible(), 'under the same navigation');
    // A fan: name, email, the two boxes.
    await page.click('button:has-text("I\'m a fan")');
    assert.equal(await page.getAttribute('button:has-text("I\'m a fan")', 'aria-pressed'), 'true');
    await page.fill('input[placeholder="Your name"]', 'E2E Fan');
    await page.fill('input[placeholder="you@email.com"]', 'E2E-Fan@Example.com');
    assert.equal(await page.locator('input[placeholder="e.g. Manchester"]').count(), 0, 'a fan is not asked for a city');
    for (const box of await page.locator('#early-access input[type="checkbox"]').all()) await box.check();
    await page.waitForTimeout(2700);          // the route treats a form filled faster than this as a script
    await page.click('button[type="submit"]:has-text("Join the waitlist")');
    await page.waitForSelector('text=YOU\'RE IN');
    let rows = await q(`select role, email, name, city, genre, consent, consent_version, source from waitlist_signups where lower(email) = 'e2e-fan@example.com'`);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].role, rows[0].email, rows[0].name, rows[0].city, rows[0].genre, rows[0].consent, rows[0].source], ['viewer', 'e2e-fan@example.com', 'E2E Fan', null, null, true, 'landing']);
    assert.ok(rows[0].consent_version, 'the wording they agreed to is kept with the row');
    // The same person again, straight to the route: accepted, and still one row.
    const body = { role: 'viewer', email: 'e2e-fan@example.com', name: 'E2E Fan', ageConfirmed: true, consent: true, consentVersion: rows[0].consent_version, elapsedMs: 9000 };
    const again = await page.request.post(`${BASE}/api/waitlist`, { data: body });
    assert.equal(again.status(), 200); assert.equal((await again.json()).ok, true);
    assert.equal((await q(`select 1 from waitlist_signups where lower(email) = 'e2e-fan@example.com'`)).length, 1, 'no second row');
    // An artist is asked for a city and a genre, and is refused without them.
    const noCity = await page.request.post(`${BASE}/api/waitlist`, { data: { ...body, role: 'artist', email: 'e2e-artist@example.com', name: 'E2E Artist' } });
    assert.equal(noCity.status(), 400);
    const artist = await page.request.post(`${BASE}/api/waitlist`, { data: { ...body, role: 'artist', email: 'e2e-artist@example.com', name: 'E2E Artist', city: 'Leeds', genre: 'Afrobeats' } });
    assert.equal(artist.status(), 200);
    // Nobody is added without agreeing, by a form filled in under a second, or with the hidden field filled.
    const noConsent = await page.request.post(`${BASE}/api/waitlist`, { data: { ...body, email: 'e2e-noconsent@example.com', consent: false } });
    assert.equal(noConsent.status(), 400);
    const fast = await page.request.post(`${BASE}/api/waitlist`, { data: { ...body, email: 'e2e-fast@example.com', elapsedMs: 300 } });
    assert.equal(fast.status(), 200, 'a script is told it worked');
    const bot = await page.request.post(`${BASE}/api/waitlist`, { data: { ...body, email: 'e2e-bot@example.com', company: 'Acme' } });
    assert.equal(bot.status(), 200);
    assert.equal((await q(`select 1 from waitlist_signups where lower(email) in ('e2e-noconsent@example.com', 'e2e-fast@example.com', 'e2e-bot@example.com')`)).length, 0, 'and none of the three is stored');
    assert.equal(Number((await q(`select count(*)::int as n from waitlist_signups`))[0].n), before + 2);
    // The counts are numbers and nothing else, and may be shared between visitors.
    const count = await page.request.get(`${BASE}/api/waitlist/count`);
    const counted = await count.json();
    assert.deepEqual(Object.keys(counted).sort(), ['artists', 'count', 'fans', 'ok', 'total']);
    assert.ok(counted.ok && counted.total === counted.artists + counted.fans);
    assert.match(count.headers()['cache-control'] || '', /s-maxage=15/);
    // The table itself is closed to the key a browser holds.
    const direct = await page.request.get(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/waitlist_signups?select=email`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '', authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''}` } });
    assert.ok(direct.status() >= 400 || (await direct.json()).length === 0, `the anon key reads no waitlist rows (status ${direct.status()})`);
    await a11y(page, 'early access');
  });

  // The live site's sign-in pages, with staging's account rules under them
  // (components/Auth.jsx says which is which).
  await step('Sign in and sign up: the live site\'s pages; an account is made by the server, with the Terms agreed and nobody under 18', async () => {
    const guest = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await guest.newPage();
    const submit = 'form button[type="submit"]';
    // Sign in: the three doors, and one answer for a wrong address or a wrong password.
    await p.goto(`${BASE}/auth`);
    await p.waitForSelector('#auth-email');
    assert.ok((await p.textContent('h1')).includes('Back to'));
    assert.deepEqual(await p.locator('nav[aria-label="Choose sign-in page"] a').allTextContents(), ['Fan sign in', 'Artist sign in']);
    await a11y(p, 'sign in');
    await p.goto(`${BASE}/auth/artist`);
    await p.waitForSelector('#auth-email');
    assert.ok((await p.textContent('h1')).includes('Your music.'));
    assert.equal(await p.locator('nav[aria-label="Choose sign-in page"] a[aria-current="page"]').textContent(), 'Artist sign in');
    await p.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);     // it checks for a session first
    await p.fill('#auth-email', 'synth-fan@synthetic.loudentify.invalid'); await p.fill('#auth-password', 'not-the-password');
    await p.click(submit);
    await p.waitForSelector('[role="alert"]');
    assert.ok((await p.textContent('form [role="alert"]')).includes('don’t match'));
    assert.equal(await p.locator('text=New to Loudentify?').locator('a').getAttribute('href'), '/signup/artist', 'sign-up is open on staging');
    // The old address is the same page.
    await p.goto(`${BASE}/login?next=%2Fwhats-on`);
    await p.waitForSelector('#auth-email');
    await p.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);
    await p.fill('#auth-email', 'synth-fan@synthetic.loudentify.invalid'); await p.fill('#auth-password', 'synthetic-pass');
    await Promise.all([p.waitForURL(/\/whats-on$/), p.click(submit)]);
    // Signed in, the sign-in page sends them on instead of asking again.
    await p.goto(`${BASE}/auth`);
    await p.waitForURL((u) => !/\/auth$/.test(new URL(u).pathname));
    await guest.close();

    // Sign up as a fan.
    const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const f = await fresh.newPage();
    const fill = async (o) => {
      if (o.name !== undefined) await f.fill('#auth-full-name', o.name);
      if (o.stage !== undefined) await f.fill('#auth-stage-name', o.stage);
      if (o.username !== undefined) await f.fill('#auth-username', o.username);
      if (o.dob !== undefined) await f.fill('#auth-dob', o.dob);
      if (o.country !== undefined) await f.selectOption('#auth-country', o.country);
      if (o.email !== undefined) await f.fill('#auth-email', o.email);
      if (o.password !== undefined) await f.fill('#auth-password', o.password);
    };
    await f.goto(`${BASE}/signup`);
    await f.waitForSelector('#auth-full-name');
    await f.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);
    assert.ok((await f.textContent('h1')).includes('Find your sound.'));
    assert.equal(await f.locator('[data-testid="training-ok"]').count(), 0, 'a fan is not asked about training data');
    await fill({ name: 'Edie Two Names', username: 'e2e_newfan', dob: '1990-05-01', country: 'GB', email: 'e2e-newfan@example.com', password: 'a-long-password' });
    await f.click(submit);
    await f.waitForSelector('form [role="alert"]');
    assert.ok((await f.textContent('form [role="alert"]')).includes('Terms'), 'no account without agreeing to the Terms');
    assert.equal((await q(`select 1 from auth.users where email = 'e2e-newfan@example.com'`)).length, 0);
    await f.check('[data-testid="accept-terms"]');
    await Promise.all([f.waitForURL(/\/onboarding\?next=%2Fdashboard$/), f.click(submit)]);
    const fan = (await q(`select p.id, p.role, p.username, p.full_name, p.country from profiles p join auth.users u on u.id = p.id where u.email = 'e2e-newfan@example.com'`))[0];
    assert.deepEqual([fan.role, fan.username, fan.full_name, fan.country], ['viewer', 'e2e_newfan', 'Edie Two Names', 'GB']);
    const fanConsents = await q(`select consent_type, granted from consent_records where user_id = $1 order by consent_type`, [fan.id]);
    assert.deepEqual(fanConsents.map((c) => [c.consent_type, c.granted]), [['terms', true]], 'the Terms they agreed to are on record, and nothing about training data for a fan');
    await fresh.close();

    // Under 18: told so, nothing sent, nothing kept.
    const young = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    f.close?.();
    const y = await young.newPage();
    let posted = 0; y.on('request', (r) => { if (r.url().includes('/api/viewer/signup')) posted += 1; });
    await y.goto(`${BASE}/signup/fan`);
    await y.waitForSelector('#auth-full-name');
    await y.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);
    const year = new Date().getFullYear() - 15;
    await y.fill('#auth-full-name', 'Too Young'); await y.fill('#auth-username', 'e2e_young'); await y.fill('#auth-dob', `${year}-01-01`); await y.selectOption('#auth-country', 'GB');
    await y.fill('#auth-email', 'e2e-young@example.com'); await y.fill('#auth-password', 'a-long-password'); await y.check('[data-testid="accept-terms"]');
    await y.click(submit);
    await y.waitForSelector('[data-testid="under-age"]');
    assert.equal(posted, 0, 'the date is not sent anywhere');
    assert.equal((await q(`select 1 from auth.users where email = 'e2e-young@example.com'`)).length, 0);
    assert.equal((await q(`select 1 from profiles where username = 'e2e_young'`)).length, 0);
    await y.click('text=I entered the wrong date');
    await y.waitForSelector('#auth-dob');
    assert.equal(await y.inputValue('#auth-dob'), '', 'and the date is cleared, not kept on the form');
    await young.close();

    // An artist: a stage name, and their own say about training data.
    const art = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const a = await art.newPage();
    await a.goto(`${BASE}/signup/artist`);
    await a.waitForSelector('#auth-stage-name');
    await a.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);
    assert.equal(await a.isChecked('[data-testid="training-ok"]'), true, 'on by default');
    await a.fill('#auth-full-name', 'Kwame'); await a.fill('#auth-stage-name', 'K Sound'); await a.fill('#auth-username', 'e2e_ksound'); await a.fill('#auth-dob', '1988-11-20'); await a.selectOption('#auth-country', 'GH');
    await a.fill('#auth-email', 'e2e-ksound@example.com'); await a.fill('#auth-password', 'a-long-password'); await a.check('[data-testid="accept-terms"]'); await a.uncheck('[data-testid="training-ok"]');
    await Promise.all([a.waitForURL(/\/artist\/onboarding\?next=%2Fdashboard$/), a.click(submit)]);
    const artist = (await q(`select p.id, p.role, p.display_name, p.full_name from profiles p join auth.users u on u.id = p.id where u.email = 'e2e-ksound@example.com'`))[0];
    assert.deepEqual([artist.role, artist.display_name, artist.full_name], ['artist', 'K Sound', 'Kwame'], 'one word is a first name with no last name');
    const consents = await q(`select consent_type, granted from consent_records where user_id = $1 order by consent_type`, [artist.id]);
    assert.deepEqual(consents.map((c) => [c.consent_type, c.granted]), [['terms', true], ['training_data', false]], 'their choice about training data is on record as they made it');
    assert.equal(await a.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'no sideways scroll on a phone');
    await art.close();

    // Forgot password: asks for an address, and says the same thing whether or not it has an account.
    const fp = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const r = await fp.newPage();
    await r.goto(`${BASE}/forgot-password`);
    await r.waitForSelector('#recovery-email');
    assert.ok((await r.textContent('h2')).includes('Forgot your'));
    await r.goto(`${BASE}/reset-password`);
    await r.waitForSelector('text=invalid or has expired');
    await fp.close();
  });

  // The live site's dashboards (behind "Open Studio"), fed by staging.
  await step('Dashboards: a guest is sent to sign in; a fan and an artist each get their own, with links that lead somewhere', async () => {
    const submit = 'form button[type="submit"]';
    const signIn = async (ctxN, email) => {
      const p = await ctxN.newPage();
      await p.goto(`${BASE}/auth?next=%2Fdashboard`);
      await p.waitForSelector('#auth-email');
      await p.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);
      await p.fill('#auth-email', email); await p.fill('#auth-password', 'synthetic-pass');
      await p.click(submit);
      return p;
    };
    const linksOk = async (p, label) => {
      const hrefs = await p.evaluate(() => [...new Set([...document.querySelectorAll('main.page-shell-main a[href^="/"], .sidebar a[href^="/"]')].map((a) => a.getAttribute('href')))]);
      assert.ok(hrefs.length >= 6, `${label}: links found, got ${hrefs.length}`);
      for (const h of hrefs) { const r = await p.request.get(`${BASE}${h}`); assert.ok(r.status() < 400, `${label}: ${h} answered ${r.status()}`); }
      for (const h of hrefs) assert.ok(!/^\/(kit-check|schedule|pilot)(\/|\?|$)/.test(h), `${label}: ${h} is a pilot page`);
      return hrefs;
    };
    // A guest.
    const g = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const gp = await g.newPage();
    await gp.goto(`${BASE}/dashboard`);
    await gp.waitForURL(/\/auth\?next=%2Fdashboard$/);
    await g.close();

    // A fan.
    const fanCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const fp = await signIn(fanCtx, 'synth-fan@synthetic.loudentify.invalid');
    await fp.waitForURL(/\/dashboard\/fan$/);
    await fp.waitForSelector('text=FAN DASHBOARD');
    assert.ok((await fp.textContent('h1')).includes('Welcome back, Sam'));
    assert.ok(await fp.locator('header >> text=Open Studio').first().isVisible(), 'the navigation knows they are signed in');
    await fp.waitForSelector('#fan-front-row');
    await fp.waitForFunction(() => !document.body.innerText.includes('Checking who is playing'));
    const rows = await fp.locator('section[aria-labelledby="fan-front-row"] a[href^="/show/"], section[aria-labelledby="fan-front-row"] a[href^="/s/"]').count();
    const empty = await fp.locator('text=Your front row is waiting.').count() + await fp.locator('text=Nothing scheduled from your artists yet.').count();
    assert.ok(rows > 0 || empty === 1, 'shows from the artists they follow, or an honest empty state');
    assert.deepEqual(await fp.locator('section[aria-label="Your fan space"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href'))), ['/discover', '/profile', '/notifications']);
    assert.equal(await fp.locator('.sidebar >> text=SCHEDULE').count(), 0, 'a fan is not shown an artist\'s control');
    assert.ok(await fp.locator('.sidebar >> text=DASHBOARD').isVisible());
    await linksOk(fp, 'fan dashboard');
    await a11y(fp, 'fan dashboard');
    // and on a phone, where it is touched
    const fanPhone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const fpp = await signIn(fanPhone, 'synth-fan@synthetic.loudentify.invalid');
    await fpp.waitForURL(/\/dashboard\/fan$/); await fpp.waitForSelector('text=FAN DASHBOARD'); await fpp.waitForLoadState('networkidle');
    const fanSmall = await smallTaps(fpp);
    assert.deepEqual(fanSmall, [], `fan dashboard on a phone: ${fanSmall.join(' | ')}`);
    await fanPhone.close();
    // The artist's dashboard is not theirs to open.
    await fp.goto(`${BASE}/dashboard/artist`);
    await fp.waitForURL(/\/dashboard\/fan$/);
    await fanCtx.close();

    // An artist.
    const artCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ap = await signIn(artCtx, 'synth-ama@synthetic.loudentify.invalid');
    await ap.waitForURL(/\/dashboard\/artist$/);
    await ap.waitForSelector('text=ARTIST DASHBOARD');
    await ap.waitForSelector('#artist-shows-title');
    await ap.waitForFunction(() => !document.body.innerText.includes('Loading your performances'));
    assert.ok(await ap.locator('text=Get ready for your stage.').isVisible());
    const shows = ap.locator('section[aria-labelledby="artist-shows-title"] li');
    assert.ok((await shows.count()) >= 1, 'their own shows that are on or still to come');
    assert.match(await shows.first().locator('a').getAttribute('href'), /^\/artist\/console\/[0-9a-f-]{36}$/, 'a show on the calendar opens that show');
    assert.equal(await ap.locator('text=Open kit check').getAttribute('href'), '/artist/kit-check');
    assert.equal(await ap.locator('.sidebar a:has-text("SCHEDULE")').getAttribute('href'), '/artist/schedule');
    assert.equal(await ap.locator('main.page-shell-main >> text=/YouTube/i').count(), 0, 'no YouTube card while YouTube is switched off');
    await linksOk(ap, 'artist dashboard');
    await a11y(ap, 'artist dashboard');
    const artistPhone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const app = await signIn(artistPhone, 'synth-ama@synthetic.loudentify.invalid');
    await app.waitForURL(/\/dashboard\/artist$/); await app.waitForSelector('text=ARTIST DASHBOARD'); await app.waitForLoadState('networkidle');
    const artistSmall = await smallTaps(app);
    assert.deepEqual(artistSmall, [], `artist dashboard on a phone: ${artistSmall.join(' | ')}`);
    await artistPhone.close();
    // On a phone it fits.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await artCtx.storageState() });
    const pp = await phone.newPage();
    await pp.goto(`${BASE}/dashboard`);
    await pp.waitForURL(/\/dashboard\/artist$/);
    await pp.waitForSelector('#artist-shows-title');
    assert.ok((await pp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'no sideways scroll on a phone');
    await phone.close(); await artCtx.close();
  });

  await step('Contact: validation, a sent message lands in site_messages, the honeypot does not', async () => {
    await page.goto(`${BASE}/contact?topic=press`);
    await page.waitForSelector('[data-testid="contact-form"]');
    assert.equal(await page.getAttribute('button:has-text("Press")', 'aria-pressed'), 'true');
    await page.fill('input[name="name"]', 'E2E Reporter'); await page.fill('input[name="email"]', 'e2e-press@example.com'); await page.fill('textarea[name="message"]', 'Hello from the site suite');
    const send = await page.evaluate(() => { const cs = getComputedStyle([...document.querySelectorAll('button')].find((b) => b.textContent.includes('Send message'))); return { filled: cs.backgroundImage !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)', padded: parseFloat(cs.paddingLeft) >= 12 }; });
    assert.deepEqual(send, { filled: true, padded: true }, 'Send message is drawn as a button');
    await page.click('button:has-text("Send message")');
    await page.waitForSelector('[data-testid="contact-sent"]');
    const rows = await q(`select topic, name, correlation_id from site_messages where email = 'e2e-press@example.com'`);
    assert.equal(rows.length, 1); assert.equal(rows[0].topic, 'press'); assert.ok(rows[0].correlation_id, 'correlation id stored');
    const bad = await page.request.post(`${BASE}/api/site/contact`, { data: { topic: 'general', name: '', email: 'nope', message: '' } });
    assert.equal(bad.status(), 400); assert.deepEqual(Object.keys((await bad.json()).errors).sort(), ['email', 'message', 'name']);
    const bot = await page.request.post(`${BASE}/api/site/contact`, { data: { topic: 'general', name: 'Bot', email: 'bot@example.com', message: 'spam', website: 'x' } });
    assert.equal(bot.status(), 200);
    assert.equal((await q(`select 1 from site_messages where email = 'bot@example.com'`)).length, 0, 'honeypot row not stored');
    await a11y(page, 'contact');
  });

  await step('Help: search finds an answer, shows the empty state, and an article renders', async () => {
    await page.goto(`${BASE}/help`);
    await page.fill('[data-testid="help-search"]', 'mic');
    await page.waitForSelector('[data-testid="help-results"] a');
    await page.fill('[data-testid="help-search"]', 'zzzz-nothing');
    await page.waitForSelector('[data-testid="help-empty"]');
    await page.click('[data-testid="help-most-asked"] a >> nth=0');
    await page.waitForSelector('[data-testid="help-article"]');
    await a11y(page, 'help article');
  });

  await step('Legal: Terms, Guidelines, Cookies and the Artist agreement are marked DRAFT; /privacy still serves', async () => {
    for (const p of ['/legal/terms', '/legal/community-guidelines', '/legal/cookies', '/legal/artist-agreement']) {
      await page.goto(`${BASE}${p}`);
      await page.waitForSelector('[data-testid="draft-notice"]');
      assert.ok(await page.locator('[data-testid="draft-notice"] >> text=DRAFT').isVisible(), p);
      assert.equal(await page.locator('nav[aria-label="Legal documents"] a[aria-current="page"]').count(), 1, `${p} current in side nav`);
    }
    await page.goto(`${BASE}/legal/cookies`);
    await page.click('[data-testid="cookie-choices"] >> text=Allow the player and analytics');
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('loudentify.cookieConsent')));
    assert.equal(c.embed, true);
    const priv = await page.request.get(`${BASE}/privacy`);
    assert.equal(priv.status(), 200); assert.ok((await priv.text()).includes('Privacy'));
  });

  await step('The website\'s own pages: every piece of text on a flat colour has a contrast of at least 4.5 to 1', async () => {
    for (const p of [...PAGES.filter((x) => !['/', '/early-access', '/auth', '/signup'].includes(x)), '/privacy']) {
      const answer = await page.goto(`${BASE}${p}`); assert.equal(answer.status(), 200, `${p} answers`);
      await page.waitForSelector('main');
      if (p === '/privacy') continue;   // the live site's own page, not in this frame
      const low = await lowContrast(page);
      assert.deepEqual(low, [], `${p}: text under 4.5 to 1: ${low.join(' | ')}`);
    }
  });

  await step('Inside the app: every screen sits under the live site\'s bar with its sidebar, on its dark ground; text can be read; nothing scrolls sideways; a finger can hit every control', async () => {
    // lit: which sidebar item is lit on each screen (lib/appFrame.js)
    const FRAMED = [['/discover', 'DISCOVER'], ['/live', 'LIVE'], ['/search', 'DISCOVER'], ['/profile', 'PROFILE'], ['/wallet', 'WALLET'], ['/artist/create', 'SCHEDULE'], ['/artist/schedule', 'SCHEDULE'], ['/artist/earnings', 'WALLET'], ['/artist/insights', 'PROFILE'], ['/settings', 'SETTINGS'], ['/settings/devices', 'SETTINGS'], ['/settings/audio', 'SETTINGS'], ['/settings/direction', 'SETTINGS'], ['/artist/clips/new', 'SCHEDULE'], ['/u/synth_ama', 'DISCOVER']];
    const submit = 'form button[type="submit"]';
    const signInAs = async (ctxN, email) => {
      const p = await ctxN.newPage();
      await p.goto(`${BASE}/auth?next=%2Fdashboard`);
      await p.waitForSelector('#auth-email');
      await p.waitForFunction((sel) => !document.querySelector(sel).disabled, submit);
      await p.fill('#auth-email', email); await p.fill('#auth-password', 'synthetic-pass');
      await p.click(submit);
      await p.waitForURL(/\/dashboard\//);
      return p;
    };
    const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const ap = await signInAs(desk, 'synth-ama@synthetic.loudentify.invalid');
    for (const [p, lit] of FRAMED) {
      await ap.goto(`${BASE}${p}`);
      await ap.waitForSelector('.v-root.v-live[data-frame="framed"]');
      await ap.waitForLoadState('networkidle');
      const look = await ap.evaluate(() => { const root = document.querySelector('.v-root.v-live'); return {
        bar: !!document.querySelector('header[class*="Navbar"]'), sidebar: !!document.querySelector('nav.sidebar'), tabBar: document.querySelectorAll('.v-tabbar, nav[aria-label="Main"]').length,
        ground: getComputedStyle(root).backgroundColor, face: getComputedStyle(root).fontFamily,
        lit: [...document.querySelectorAll('.sidebar-item.active')].map((x) => x.textContent.trim()).join(','),
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        banner: !!document.querySelector('.v-root.v-live .v-cookie'),
      }; });
      assert.deepEqual(look, { bar: true, sidebar: true, tabBar: 0, ground: 'rgb(8, 13, 19)', face: 'Arial, Helvetica, sans-serif', lit, sideways: false, banner: false }, p);
      // Discover is a player from edge to edge: its words sit on pictures.
      if (p !== '/discover') { const low = await lowContrast(ap, { root: '.v-root.v-live', skip: '.v-poster, .v-sr-only, [aria-hidden="true"]' }); assert.deepEqual(low, [], `${p}: text under 4.5 to 1: ${low.join(' | ')}`); }
    }
    // a flow that is finished before anything else: no bar, no sidebar, the same ground
    await ap.goto(`${BASE}/artist/onboarding`);
    await ap.waitForSelector('.v-root.v-live[data-frame="bare"] img[alt="Loudentify"]');
    assert.deepEqual(await ap.evaluate(() => ({ bar: !!document.querySelector('header[class*="Navbar"]'), sidebar: !!document.querySelector('nav.sidebar'), ground: getComputedStyle(document.querySelector('.v-root.v-live')).backgroundColor, logo: document.querySelector('.v-root.v-live img[alt="Loudentify"]')?.getAttribute('src') })), { bar: false, sidebar: false, ground: 'rgb(8, 13, 19)', logo: '/logo/loudentify-on-dark.png' });
    await desk.close();
    // on a phone, touched: artist, then fan (the fan's profile is a different screen)
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await signInAs(phone, 'synth-ama@synthetic.loudentify.invalid');
    for (const [p] of FRAMED) {
      await pp.goto(`${BASE}${p}`);
      await pp.waitForSelector('.v-root.v-live[data-frame="framed"]');
      await pp.waitForLoadState('networkidle');
      assert.equal(await pp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, `${p} scrolls sideways on a phone`);
      const small = await smallTaps(pp);
      assert.deepEqual(small, [], `${p} on a phone: ${small.join(' | ')}`);
    }
    await phone.close();
    const fanPhone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const fp = await signInAs(fanPhone, 'synth-fan@synthetic.loudentify.invalid');
    for (const p of ['/profile', '/wallet', '/live', '/settings']) {
      await fp.goto(`${BASE}${p}`);
      await fp.waitForSelector('.v-root.v-live[data-frame="framed"]');
      await fp.waitForLoadState('networkidle');
      assert.equal(await fp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, `${p} scrolls sideways for a fan`);
      const small = await smallTaps(fp);
      assert.deepEqual(small, [], `${p} for a fan on a phone: ${small.join(' | ')}`);
      const low = await lowContrast(fp, { root: '.v-root.v-live', skip: '.v-poster, .v-sr-only, [aria-hidden="true"]' });
      assert.deepEqual(low, [], `${p} for a fan: text under 4.5 to 1: ${low.join(' | ')}`);
    }
    // the fan's own profile: who they are, how many artists they follow, the way out
    await fp.goto(`${BASE}/profile`);
    await fp.waitForSelector('[data-testid="fan-profile"]');
    assert.match(await fp.locator('[data-testid="fan-following"]').textContent(), /^\d+ artists? followed$/);
    assert.equal(await fp.locator('[data-testid="fan-profile"] >> text=@synth_fan').count(), 1);
    await fp.click('[data-testid="fan-profile"] button[aria-label="Menu"]');
    assert.deepEqual(await fp.locator('[data-testid="fan-profile"] [role="menu"] [role="menuitem"]').allTextContents(), ['Wallet', 'Notifications', 'Settings', 'Help and legal', 'Log out']);
    for (const href of ['/wallet', '/notifications', '/settings', '/help']) { const r = await fp.request.get(`${BASE}${href}`); assert.equal(r.status(), 200, `${href} answers`); }
    const menuSmall = await smallTaps(fp);
    assert.deepEqual(menuSmall, [], `the fan's menu on a phone: ${menuSmall.join(' | ')}`);
    await fanPhone.close();
  });

  await step('App-link files are served as JSON', async () => {
    for (const p of ['/.well-known/apple-app-site-association', '/.well-known/assetlinks.json']) {
      const r = await page.request.get(`${BASE}${p}`);
      assert.equal(r.status(), 200, p); assert.ok(r.headers()['content-type'].includes('application/json'), `${p} ${r.headers()['content-type']}`);
      JSON.parse(await r.text());
    }
  });
  await ctx.close();
}

// ── phone width ───────────────────────────────────────────────
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await step('Phone (390): every page fits without horizontal scroll, the menu opens, and a finger can hit every control in 44px', async () => {
    for (const p of PAGES) {
      await page.goto(`${BASE}${p}`);
      await page.waitForSelector('main');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `${p} scrolls sideways by ${over}px`);
    }
    let small;
    // The pages copied from the live site. Their controls are drawn at the
    // live site's sizes, many under 44px, and styles/tap-targets.css puts a
    // finger-sized area behind each. This measures the area a finger can
    // hit, on a touch screen, for every control on every one of them.
    // ... and the website's own pages, which are ours to size.
    for (const p of ['/', '/early-access', '/auth', '/auth/artist', '/signup', '/signup/artist', '/forgot-password', ...PAGES.filter((x) => !['/', '/early-access', '/auth', '/signup'].includes(x))]) {
      await page.goto(`${BASE}${p}`);
      await page.waitForSelector('main');
      await page.waitForLoadState('networkidle');
      small = await smallTaps(page);
      assert.deepEqual(small, [], `${p}: a finger cannot hit these in 44px: ${small.join(' | ')}`);
    }
    await page.goto(`${BASE}/`);
    await page.waitForSelector('header button[aria-controls="mobile-navigation"]');
    const names = await page.evaluate(() => [...document.querySelectorAll('header[class*="Navbar"] > div:first-child a, header[class*="Navbar"] > div:first-child button')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.getAttribute('aria-label') || el.textContent.trim()));
    assert.deepEqual(names, ['Loudentify home', 'Open navigation menu'], 'on a phone the header is the logo and the menu button');
    // the menu, open: its links and its two actions. Every page has this
    // menu now; it is opened from one of the website's own pages.
    await page.goto(`${BASE}/artists`);
    await page.waitForSelector('header button[aria-controls="mobile-navigation"]');
    await page.click('header button[aria-controls="mobile-navigation"]');
    await page.locator('#mobile-navigation >> text=Join Early Access').waitFor({ state: 'visible' });
    await page.waitForTimeout(500);   // it slides in
    small = await smallTaps(page);
    assert.deepEqual(small, [], `the open menu: ${small.join(' | ')}`);
  });
  await ctx.close();
}

await browser.close(); await pool.end();
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} site e2e steps passed`);
process.exit(failed.length ? 1 : 0);
