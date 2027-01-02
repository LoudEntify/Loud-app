// tests/e2e/artist.e2e.mjs — the artist experience and the live pipeline,
// end to end with the test doubles: onboarding with the mock YouTube
// connection, scheduling (30-minute rule), Kit Check with a fake camera,
// the console going live (forced inside the window for the test), the
// fake egress recording to files, a Versus stage request confirmed by the
// other artist, the viewer seeing the view change, end show with the key
// rotated and insights computed, a clip saved.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/loudentify_test';
const pool = new pg.Pool({ connectionString: DATABASE_URL });
const q = async (sql, params) => (await pool.query(sql, params)).rows;
const results = [];
async function step(name, fn) { try { await fn(); results.push(['PASS', name]); console.log(`✔ ${name}`); } catch (e) { results.push(['FAIL', name, e.message]); console.error(`✗ ${name}\n   ${e.message}`); } }
const consent = (page) => page.evaluate(() => localStorage.setItem('loudentify.cookieConsent', JSON.stringify({ version: 1, decided: true, necessary: true, embed: true, analytics: true })));

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
async function artistContext(email) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera', 'microphone'] });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`); await consent(page); await page.goto(`${BASE}/login`);
  // /login is the live site's sign-in page since 7 December (components/Auth.jsx).
  await page.fill('#auth-email', email); await page.fill('#auth-password', 'synthetic-pass'); await page.click('button[type="submit"]:has-text("Step inside")');
  await page.waitForURL((u) => !/\/(login|auth)(\/|\?|$)/.test(new URL(u).pathname), { timeout: 20000 });
  return { ctx, page };
}

const A = await artistContext('synth-ama@synthetic.loudentify.invalid');
const amaId = (await q(`select id from auth.users where email = 'synth-ama@synthetic.loudentify.invalid'`))[0].id;
let showId = null;

await step('Onboarding: agreement with the training-data line, mock YouTube connection with readiness, mic saved to a place', async () => {
  await A.page.goto(`${BASE}/artist/onboarding`);
  await A.page.waitForSelector('[data-testid="artist-onboarding"]', { timeout: 20000 });
  await A.page.click('[data-testid="step-agreement"]');
  await A.page.waitForSelector('[data-testid="artist-agreement"]');
  await A.page.click('[data-testid="agree-continue"]');
  await A.page.waitForSelector('[data-testid="youtube-step"]', { timeout: 10000 });
  await A.page.click('[data-testid="connect-youtube"]');
  await A.page.waitForSelector('[data-testid="step-youtube"] >> text=Connected', { timeout: 15000 });
  const consentRows = await q(`select consent_type, granted from consent_records where user_id = $1 order by recorded_at desc`, [amaId]);
  assert.ok(consentRows.some((c) => c.consent_type === 'training_data' && c.granted === true), 'training-data choice recorded');
  const audit = await q(`select action from audit.audit_log where actor_id = $1 and action = 'youtube.connected'`, [amaId]);
  assert.equal(audit.length, 1, 'connection audited');
  const status = await q(`select channel_id, live_enabled from identity.youtube_connections where user_id = $1`, [amaId]);
  assert.equal(status[0].live_enabled, true);
  if (!(await A.page.locator('text=Save my first place').isVisible())) await A.page.click('[data-testid="step-mic"]');
  await A.page.waitForSelector('text=Save my first place');
  await A.page.click('text=Save my first place');
  await A.page.waitForSelector('[data-testid="step-camera"] >> text=Done', { timeout: 10000 }).catch(() => {});
  const places = await q(`select name, mic_label from places where artist_id = $1`, [amaId]);
  assert.equal(places.length, 1);
});

await step('Schedule: 29 minutes ahead is refused, 31 is booked, the broadcast exists on the mock channel and reminders are set', async () => {
  await A.page.goto(`${BASE}/artist/schedule`);
  await A.page.waitForSelector('[data-testid="schedule-screen"]', { timeout: 20000 });
  const pad = (n) => String(n).padStart(2, '0');
  const soon = new Date(Date.now() + 29 * 60000);
  await A.page.fill('input[type="date"]', `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}`);
  await A.page.fill('input[type="time"]', `${pad(soon.getHours())}:${pad(soon.getMinutes())}`);
  await A.page.fill('input[placeholder="Give your show a name"]', 'E2E solo set');
  await A.page.click('[data-testid="book-show"]');
  await A.page.waitForSelector('text=The earliest start is 30 minutes from now.');
  const ok = new Date(Date.now() + 31 * 60000);
  await A.page.fill('input[type="date"]', `${ok.getFullYear()}-${pad(ok.getMonth() + 1)}-${pad(ok.getDate())}`);
  await A.page.fill('input[type="time"]', `${pad(ok.getHours())}:${pad(ok.getMinutes())}`);
  await A.page.click('[data-testid="book-show"]');
  await A.page.waitForSelector('[data-testid="booked"]', { timeout: 20000 });
  const rows = await q(`select id, youtube_video_id, youtube_broadcast_id, delivery from shows where title = 'E2E solo set' and artist_id = $1 order by created_at desc limit 1`, [amaId]);
  showId = rows[0].id;
  assert.ok(rows[0].youtube_broadcast_id, 'broadcast created at scheduling');
  const bc = await q(`select state, chat_disabled from broadcasts where show_id = $1`, [showId]);
  assert.equal(bc[0].state, 'ready'); assert.equal(bc[0].chat_disabled, true);
  const keys = await q(`select key_enc from identity.stream_keys where broadcast_id = (select id from broadcasts where show_id = $1)`, [showId]);
  assert.equal(keys.length, 1); assert.ok(keys[0].key_enc.startsWith('v1.') && !keys[0].key_enc.includes('mock-key'), 'stream key stored encrypted');
  const rem = await q(`select dedupe_key from notifications where user_id = $1 and dedupe_key like 'show:' || $2 || ':reminder:%'`, [amaId, showId]);
  assert.deepEqual(rem.map((r) => r.dedupe_key.split(':').pop()).sort(), ['30']);
});

await step('Kit Check: the six steps in order (camera, more cameras, microphone, backing track and earphones, this computer, summary), results saved per item', async () => {
  const at = async (name) => { await A.page.waitForSelector(`[data-testid="kit-check"][data-step="${name}"]`, { timeout: 15000 }); await A.page.waitForSelector(`[data-testid="kit-step-${name}"]`); };
  const next = () => A.page.click('[data-testid="kit-next"]');
  await A.page.goto(`${BASE}/artist/kit-check?show=${showId}`);
  await A.page.waitForSelector('[data-testid="kit-check"]', { timeout: 20000 });
  // The walk wears the live site's look, like every other screen in the app.
  assert.equal(await A.page.evaluate(() => !!document.querySelector('.v-root.v-live [data-testid="kit-check"]')), true, 'Kit Check sits in the live look');
  assert.equal(await A.page.locator('[data-testid="kit-settings"]').getAttribute('href'), '/settings', 'a Settings button on the walk');

  // 1. This computer's camera: the picture, the three crops, a camera to choose.
  await at('camera');
  for (const crop of ['Conversation', 'Performing', 'Corner']) await A.page.click(`button:has-text("${crop}")`);
  await A.page.waitForSelector('[data-testid="check-camera_frames"][data-status="ready"]', { timeout: 20000 });
  await A.page.waitForFunction(() => document.querySelector('[data-testid="kit-camera-select"]')?.options.length >= 1);
  assert.equal(await A.page.locator('[data-testid="kit-previous"]').isDisabled().catch(() => true), true, 'nothing before the first step');

  // 2. More cameras. Add camera opens a panel on this page. It was a link
  // to /camera, a page the website has never had (Korey, 7 Dec: "showing
  // the 404"). This server has no camera service, so the panel says it
  // could not make a code; with one it shows the code.
  await next(); await at('cameras');
  await A.page.click('[data-testid="kit-add-camera"]');
  await A.page.waitForSelector('[data-testid="kit-add-panel"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="kit-add-panel-code"]') || document.querySelector('[data-testid="kit-add-panel-error"]'));
  assert.match(new URL(A.page.url()).pathname, /^\/artist\/kit-check$/, 'Add camera stays on Kit Check');
  assert.equal(await A.page.locator('text=This page could not be found').count(), 0);
  await A.page.click('[data-testid="kit-add-panel-done"]');

  // 3. Microphone: a sound card to choose, a level, Hear yourself.
  await next(); await at('mic');
  await A.page.waitForSelector('[data-testid="check-mic_signal"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="kit-mic-select"]')?.options.length >= 1);
  await A.page.waitForSelector('[data-testid="kit-mic-meter"]');
  await A.page.waitForSelector('[data-testid="kit-hear-yourself"]');

  // 4. Backing track and earphones: the answer, and the sound desk with the
  // backing track, the delay calibration and the vocal chain (Korey, 7 Dec:
  // "does not include the backing track, earphone calibration").
  await next(); await at('track');
  await A.page.click('[data-testid="kit-earphones-wired"]');
  await A.page.waitForSelector('[data-testid="kit-sound-desk"]');
  const desk = (await A.page.locator('[data-testid="kit-sound-desk"]').innerText()).toLowerCase();
  for (const word of ['backing', 'calibrat']) assert.ok(desk.includes(word), `the sound desk has "${word}" on it`);

  // 5. This computer: connection measured, power read, Do Not Disturb on your word.
  await next(); await at('phone');
  await A.page.waitForSelector('[data-testid="check-connection"][data-status="ready"]', { timeout: 15000 }).catch(async (e) => { throw new Error(`connection check: ${await A.page.locator('[data-testid="check-connection"]').innerText().catch(() => '?')} — ${e.message}`); });
  await A.page.click('button:has-text("Turn on")');
  await A.page.waitForSelector('[data-testid="check-dnd"][data-status="ready"]');

  // 6. Summary: one row per step, a verdict, saved per item.
  await next(); await at('ready');
  for (const k of ['camera', 'cameras', 'mic', 'track', 'phone']) await A.page.waitForSelector(`[data-testid="kit-summary-${k}"]`);
  await A.page.waitForSelector('[data-testid="kit-verdict"]');
  assert.equal(await A.page.locator('[data-testid="kit-next"]').count(), 0, 'nothing after the last step');
  await A.page.click('[data-testid="kit-save"]');
  await A.page.waitForSelector('[data-testid="kit-save"]:has-text("Saved")');
  const items = await q(`select item, status from kit_check_results where show_id = $1 order by item`, [showId]);
  assert.ok(items.length >= 6, `results saved (${items.length})`);
  assert.ok(items.find((i) => i.item === 'camera_frames')?.status === 'ready');
  const journey = await q(`select count(*)::int as n from journey_events where event = 'kitcheck.item' and show_id = $1`, [showId]);
  assert.ok(journey[0].n >= 6);

  // A setup saved on this browser is listed, and kept for the next visit.
  await A.page.click('[data-testid="kit-save-setup"]');
  await A.page.waitForSelector('[data-testid="kit-setups"]');
  assert.ok(await A.page.evaluate(() => JSON.parse(localStorage.getItem('loud.webKitSetups.v1') || '[]').length >= 1), 'the setup is kept on this browser');
});

await step('Console: the show goes live, the fake egress records to files, delivery is reported, the viewer page sees it live', async () => {
  // move the slot into the window (the test cannot wait 31 minutes)
  await q(`update shows set slated_at = now() + interval '2 minutes' where id = $1`, [showId]);
  // A solo show opens the studio: the controller's board (Korey, 8 Dec:
  // "the board they see is the controller board ... from one dashboard.
  // Separated by functions").
  await A.page.goto(`${BASE}/artist/console/${showId}`);
  await A.page.waitForSelector('[data-testid="studio-board"]', { timeout: 20000 });
  await A.page.waitForSelector('[data-testid="board-before"]');
  for (const key of ['picture', 'direction', 'colour', 'sound', 'prompts', 'devices', 'audience']) await A.page.waitForSelector(`[data-testid="board-${key}"]`);
  assert.equal(await A.page.locator('[data-testid="board-live"]').innerText(), 'NOT LIVE YET');
  assert.equal(await A.page.locator('[data-testid="board-push-prompt"]').isDisabled(), true, 'no prompt before the show is live');
  await A.page.click('[data-testid="go-live-now"]');
  await A.page.waitForSelector('[data-testid="board-live"]:has-text("LIVE ·")', { timeout: 20000 });
  await A.page.waitForSelector('[data-testid="delivery-state"]:has-text("DELIVERING")', { timeout: 15000 });
  const directorCuts = async () => (await q(`select coalesce(program->>'cut', 'main') as cut, coalesce((program->>'cutSeq')::int, 0) as n, program->>'by' as by, program->>'mode' as mode from shows where id = $1`, [showId]))[0];
  const asArtist = (path, body) => A.page.evaluate(async ([p, b]) => {
    const key = Object.keys(localStorage).find((k) => k.includes('auth-token'));
    const token = JSON.parse(localStorage.getItem(key)).access_token;
    const r = await fetch(p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(b) });
    return { status: r.status, data: await r.json().catch(() => null) };
  }, [path, body]);
  const written = async () => (await q(`select (select count(*)::int from director_decisions where session_id = $1) as decisions, (select count(*)::int from director_audio where session_id = $1) as audio, (select count(*)::int from director_performances where session_id = $1) as performances`, [showId]))[0];
  const soundNow = { v: 1, age_ms: 40, level: -21, floor: -57, voice: true, voice_ms: 2650, quiet_ms: 0, onsets: 1.8, energy: 0.91 };
  const track = { hash: 'abcdef0123456789abcdef0123456789', playing: true, position_ms: 42000 };
  const threeBins = { v: 1, bin_ms: 500, from_ago_ms: 2500, n: 3, b: [[-54, 0, 0], [-21, 1, 2], [-18, 1, 1]] };
  // ── BEFORE A PERFORMANCE (Korey, 20 Dec) ─────────────────────
  // "the record/data flywheel only fires or takes effect when the
  // perform button is tapped and performance starts." The show is live
  // and the artist is talking: with two cameras and the pace on lively
  // the director makes no cut, a camera taken by hand is not written
  // down, and the sound facts are dropped. Nothing is in the store.
  assert.equal(await A.page.locator('[data-testid="board-auto"]').isDisabled(), true, 'Auto and Manual wait for a performance');
  assert.match(await A.page.locator('[data-testid="board-perform-line"]').innerText(), /^Tap Perform when a song starts/);
  await A.page.click('[data-testid="board-pace-lively"]');
  await A.page.click('[data-testid="board-transition-fade"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="board-transition-fade"]')?.getAttribute('aria-pressed') === 'true');
  const roomName = (await q(`select room_name from shows where id = $1`, [showId]))[0].room_name;
  await q(`insert into camfeed_pairings (slot, code, created_by, expires_at, used_at, role, context, last_seen_at, target_room) values ('a', 'E2ECAM', $1, now() + interval '6 hours', now() - interval '5 minutes', 'close', 'show', now(), $2)`, [amaId, roomName]);
  await A.page.waitForTimeout(8000);
  assert.deepEqual([(await directorCuts()).cut, (await directorCuts()).n], ['main', 0], 'between performances the director rests, however long the shot has been held');
  const talkCut = await asArtist(`/api/artist/shows/${showId}/program`, { take: 'close', by: 'controller', audio: { now: soundNow, track } });
  assert.ok(talkCut.status === 200 && talkCut.data.program.cut === 'close', 'a camera can still be taken by hand while talking');
  await asArtist(`/api/artist/shows/${showId}/program`, { take: 'main', by: 'controller' });
  const talkBeat = await asArtist(`/api/artist/shows/${showId}/tick`, { v: 2, healthy: { a: true, b: true }, audio: { now: soundNow, track, bins: threeBins } });
  assert.equal(talkBeat.data.audioKept, 3, 'the device is told it may forget the bins');
  assert.deepEqual(await written(), { decisions: 0, audio: 0, performances: 0 }, 'and nothing was written for training while the artist was talking');
  // ── PERFORM ──────────────────────────────────────────────────
  // One button, one question (who cuts), and the performance is on.
  await A.page.click('[data-testid="board-perform-go"]');
  assert.equal(await A.page.locator('[data-testid="board-perform-cue"]').isDisabled(), true, 'saved cuts cannot be chosen with no cued track loaded');
  await A.page.click('[data-testid="board-perform-auto"]');
  await A.page.waitForSelector('[data-testid="board-perform-status"]:has-text("PERFORMANCE 1")', { timeout: 10000 });
  await A.page.waitForFunction(() => document.querySelector('[data-testid="board-auto"]')?.getAttribute('aria-pressed') === 'true');
  // The board shows the performance the moment the button is pressed and the server's answer follows, so the row is waited for.
  let perfRow = [];
  for (let i = 0; i < 20 && !perfRow.length; i += 1) { perfRow = await q(`select n, direction, started_by, ended_at, started_offset_ms, schema_version from director_performances where session_id = $1`, [showId]); if (!perfRow.length) await A.page.waitForTimeout(500); }
  assert.ok(perfRow.length === 1 && perfRow[0].n === 1 && perfRow[0].direction === 'auto' && perfRow[0].started_by === 'controller' && perfRow[0].ended_at === null && perfRow[0].started_offset_ms > 0 && perfRow[0].schema_version === 3, `the performance is its own row, open while it runs, got ${JSON.stringify(perfRow)}`);
  // Direction on the board: who is cutting this performance.
  await A.page.click('[data-testid="board-manual"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="board-manual"]')?.getAttribute('aria-pressed') === 'true');
  await A.page.click('[data-testid="board-auto"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="board-auto"]')?.getAttribute('aria-pressed') === 'true');
  await A.page.waitForTimeout(900); // the pace is saved a moment after the last change
  const prog = (await q(`select program from shows where id = $1`, [showId]))[0].program;
  assert.equal(prog.mode, 'auto'); assert.equal(prog.transition.type, 'fade'); assert.equal(prog.by, 'controller', 'the board changes the programme as the controller');
  assert.deepEqual([prog.perf.on, prog.perf.n, prog.perf.direction], [true, 1, 'auto'], 'the performance is part of the programme every screen reads');
  assert.equal((await q(`select settings from direction_settings where artist_id = $1`, [amaId]))[0]?.settings?.pace, 'lively', 'the pace chosen on the board is the artist\'s saved direction');
  // The director, asked to cut this performance: with a second camera
  // in the show's room it cuts to it and back, on its own, at the lively
  // pace chosen above.
  const startN = (await directorCuts()).n;
  let seen = null;
  for (let i = 0; i < 20 && !(seen && seen.n >= startN + 2); i += 1) { await A.page.waitForTimeout(1500); seen = await directorCuts(); }
  assert.ok(seen.n >= startN + 2, `the director cut away and came back on its own, got ${JSON.stringify(seen)}`);
  assert.equal(seen.by, 'director'); assert.equal(seen.mode, 'auto', 'its own cuts leave the show on Auto');
  // Manual override: the director stops the moment a person takes charge.
  await A.page.click('[data-testid="board-manual"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="board-manual"]')?.getAttribute('aria-pressed') === 'true');
  const held = await directorCuts();
  await A.page.waitForTimeout(9000);
  const after = await directorCuts();
  assert.equal(after.n, held.n, `on Manual the director made no cut in nine seconds, got ${JSON.stringify(after)}`);
  assert.equal(after.mode, 'manual');
  // And Auto hands it back.
  await A.page.click('[data-testid="board-auto"]');
  for (let i = 0; i < 20 && !(seen && seen.n > held.n); i += 1) { await A.page.waitForTimeout(1500); seen = await directorCuts(); }
  assert.ok(seen.n > held.n && seen.by === 'director', `back on Auto the director cuts again, got ${JSON.stringify(seen)}`);
  // Every one of those decisions is written down for training
  // (lib/director/decisionLog.js): the director's cuts as the rules', the
  // presses by hand as a person's, each with its place in the show and
  // the cameras there were to choose from. Read from the real table.
  const logged = await q(`select source, payload->>'label' as label, count(*)::int as n from director_decisions where session_id = $1 and payload->>'type' = 'programme' group by 1, 2`, [showId]);
  const count = (label) => logged.filter((r) => r.label === label).reduce((a, r) => a + r.n, 0);
  assert.ok(count('rules') >= 2 && logged.every((r) => (r.label === 'rules') === (r.source === 'rule')), `the director's cuts are logged as the rules', got ${JSON.stringify(logged)}`);
  assert.ok(count('human-live') >= 2, `the presses by hand are logged as a person's, got ${JSON.stringify(logged)}`);
  const stamped = (await q(`select count(*)::int as n, count(*) filter (where (payload->>'perf')::int = 1 and schema_version = 3)::int as ok from director_decisions where session_id = $1`, [showId]))[0];
  assert.ok(stamped.n > 0 && stamped.n === stamped.ok, `every decision says which performance it was in, got ${JSON.stringify(stamped)}`);
  const lastCut = (await q(`select payload from director_decisions where session_id = $1 and payload->>'label' = 'rules' and payload->'cut' <> 'null'::jsonb order by id desc limit 1`, [showId]))[0].payload;
  assert.ok(['main', 'close'].every((c) => lastCut.context.cameras.includes(c)), `a cut says which cameras there were to choose from, got ${JSON.stringify(lastCut.context)}`);
  assert.ok(Number.isInteger(lastCut.offset_ms) && lastCut.offset_ms > 0 && Number.isInteger(lastCut.held_ms) && lastCut.held_ms > 0, `and where in the show it fell and how long the last shot was held, got ${JSON.stringify(lastCut)}`);
  const sess = await q(`select kind, show_id, ended_at from director_sessions where id = $1`, [showId]);
  assert.ok(sess.length === 1 && sess[0].kind === 'show' && sess[0].ended_at === null, `one session for the show, open while it runs, got ${JSON.stringify(sess)}`);
  // The sound facts (lib/audio/soundFacts.js), through the real routes into
  // the real tables: a heartbeat carrying a chunk of half-second bins
  // writes one row and says how many it kept, and a cut carrying the
  // sound at that moment has it beside the decision. (A browser under
  // test has no microphone to measure, so the numbers are sent by hand.)
  const beat = await asArtist(`/api/artist/shows/${showId}/tick`, { v: 2, healthy: { a: true, b: true }, audio: { now: soundNow, track, bins: threeBins } });
  assert.ok(beat.status === 200 && beat.data.audioKept === 3, `the heartbeat kept the three bins, got ${JSON.stringify([beat.status, beat.data?.audioKept])}`);
  const audioRow = (await q(`select slot, bin_ms, bins, track, offset_ms, started_at, performance from director_audio where session_id = $1 order by id desc limit 1`, [showId]))[0];
  assert.deepEqual([audioRow.slot, audioRow.bin_ms, audioRow.bins, audioRow.track, audioRow.performance], ['a', 500, [[-54, 0, 0], [-21, 1, 2], [-18, 1, 1]], track, 1], 'inside a performance the bins are written, with its number');
  assert.ok(Number.isInteger(audioRow.offset_ms) && audioRow.offset_ms > 0, `the bins are placed in the show, got ${audioRow.offset_ms}`);
  // A stranger's numbers are checked, not trusted: nonsense is refused whole and writes nothing.
  const bad = await asArtist(`/api/artist/shows/${showId}/tick`, { v: 2, healthy: { a: true, b: true }, audio: { bins: { v: 1, bin_ms: 500, from_ago_ms: 1000, n: 1, b: [['loud', 1, 0]] } } });
  assert.equal(bad.data.audioKept, 0);
  const cutWithSound = await asArtist(`/api/artist/shows/${showId}/program`, { transition: { type: 'cut' }, by: 'controller', audio: { now: soundNow, track } });
  assert.equal(cutWithSound.status, 200);
  const beside = (await q(`select payload->'audio' as audio from director_decisions where session_id = $1 and payload->>'label' = 'human-live' order by id desc limit 1`, [showId]))[0].audio;
  assert.deepEqual([beside.level, beside.voice, beside.voice_ms, beside.onsets, beside.track.position_ms], [-21, true, 2650, 1.8, 42000], `the sound is beside the decision, got ${JSON.stringify(beside)}`);
  // The artist's verdict on a cut (lib/director/feedback.js), through the real route into the real table.
  const seq = (await directorCuts()).n;
  const fb = await asArtist(`/api/artist/shows/${showId}/decisions`, { cut_seq: seq, verdict: 'bad', reason: 'too-early' });
  assert.ok(fb.status === 200 && fb.data.ok && /^[0-9a-f-]{36}$/.test(fb.data.decision_id), `a verdict on the cut on air is saved, got ${JSON.stringify(fb)}`);
  const fbRow = (await q(`select f.verdict, f.reason_code, f.artist_id, d.payload->'cut'->>'to' as cut_to, (d.payload->>'cut_seq')::int as seq from director_feedback f join director_decisions d on d.decision_id = f.decision_id where f.session_id = $1 order by f.id desc limit 1`, [showId]))[0];
  assert.deepEqual([fbRow.verdict, fbRow.reason_code, fbRow.seq, Boolean(fbRow.cut_to), Boolean(fbRow.artist_id)], ['bad', 'too-early', seq, true, true], 'against the cut it names, which is a cut, by the artist');
  // Negative cases: a cut that is not this show's, and something that is not a verdict.
  assert.equal((await asArtist(`/api/artist/shows/${showId}/decisions`, { decision_id: '00000000-0000-4000-8000-000000000000', verdict: 'good' })).status, 404);
  assert.equal((await asArtist(`/api/artist/shows/${showId}/decisions`, { cut_seq: 999999, verdict: 'good' })).status, 404);
  assert.equal((await asArtist(`/api/artist/shows/${showId}/decisions`, { cut_seq: seq, verdict: 'meh' })).status, 400);
  assert.equal((await asArtist(`/api/artist/shows/00000000-0000-4000-8000-000000000000/decisions`, { cut_seq: 1, verdict: 'good' })).status, 404, 'a show that does not exist');
  // ── END PERFORMANCE ──────────────────────────────────────────
  // Not End show: the show stays live, the picture goes back to the
  // main camera, the performance's row is given its end, and the
  // director and the record both stop until the next one.
  const beforeEnd = await written();
  await A.page.click('[data-testid="board-perform-end"]');
  await A.page.waitForSelector('[data-testid="board-perform-go"]', { timeout: 10000 });
  assert.match(await A.page.locator('[data-testid="board-perform-line"]').innerText(), /^Performance 1 has ended/);
  assert.equal(await A.page.locator('[data-testid="board-live"]').innerText().then((t) => t.startsWith('LIVE')), true, 'the show is still live');
  let ended = null;
  for (let i = 0; i < 20 && !ended?.ended_at; i += 1) { ended = (await q(`select ended_at, ended_by, ended_offset_ms - started_offset_ms as ran_ms from director_performances where session_id = $1 and n = 1`, [showId]))[0]; if (!ended?.ended_at) await A.page.waitForTimeout(500); }
  assert.ok(ended.ended_at && ended.ended_by === 'controller' && ended.ran_ms > 5000, `performance 1 has its end and its length, got ${JSON.stringify(ended)}`);
  const rest = await directorCuts();
  assert.equal(rest.cut, 'main', 'it ends on the main camera');
  await A.page.waitForTimeout(8000);
  assert.equal((await directorCuts()).n, rest.n, 'after End performance the director made no cut in eight seconds');
  await asArtist(`/api/artist/shows/${showId}/program`, { take: 'close', by: 'controller' });
  await asArtist(`/api/artist/shows/${showId}/tick`, { v: 2, healthy: { a: true, b: true }, audio: { now: soundNow, track, bins: { ...threeBins, from_ago_ms: 1500 } } });
  const afterEnd = await written();
  assert.deepEqual([afterEnd.decisions, afterEnd.audio], [beforeEnd.decisions, beforeEnd.audio], 'and nothing more is written until the next performance');
  // A second song, by hand this time, left on: ending the show ends it (checked in the next step).
  const second = await asArtist(`/api/artist/shows/${showId}/program`, { perform: 'start', direction: 'manual', by: 'artist' });
  assert.deepEqual([second.status, second.data.program.perf.n, second.data.program.perf.on, second.data.program.mode], [200, 2, true, 'manual']);
  assert.equal((await asArtist(`/api/artist/shows/${showId}/program`, { perform: 'start', direction: 'nobody' })).status, 400, 'who cuts has to be one of the three');
  assert.deepEqual((await q(`select n, direction, started_by, ended_at from director_performances where session_id = $1 order by n`, [showId])).map((r) => [r.n, r.direction, r.started_by, r.ended_at === null]), [[1, 'auto', 'controller', false], [2, 'manual', 'artist', true]]);
  await q(`update camfeed_pairings set revoked_at = now() where code = 'E2ECAM'`);
  const s = await q(`select actual_started_at, delivery_state, state from shows where id = $1`, [showId]);
  assert.ok(s[0].actual_started_at && s[0].delivery_state === 'ok');
  const bc = await q(`select state, delivery_state from broadcasts where show_id = $1`, [showId]);
  assert.equal(bc[0].state, 'live');
  const dir = `${process.cwd()}/.cache/egress/${showId}`;
  assert.ok(fs.existsSync(`${dir}/recording.ndjson`) && fs.existsSync(`${dir}/training.ndjson`), 'recording and training copy files exist');
  assert.ok(fs.readFileSync(`${dir}/recording.ndjson`, 'utf8').split('\n').filter(Boolean).length >= 2, 'frames were recorded');
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('youtube-')), 'one egress output goes to YouTube');
  const audit = await q(`select action from audit.audit_log where subject_id = $1 and action in ('show.started')`, [showId]);
  assert.equal(audit.length, 1);
  // A prompt, from the board.
  await A.page.fill('[data-testid="board-prompt-body"]', 'Slow one or banger?');
  await A.page.fill('[data-testid="board-prompt-option-0"]', 'Slow'); await A.page.fill('[data-testid="board-prompt-option-1"]', 'Banger');
  await A.page.click('[data-testid="board-push-prompt"]');
  await A.page.waitForSelector('[data-testid="board-open-prompt"] >> text=Slow one or banger?', { timeout: 10000 });
  const V = await browser.newContext({ viewport: { width: 390, height: 844 } }); const vp = await V.newPage();
  await vp.goto(`${BASE}/show/${showId}`); await consent(vp); await vp.goto(`${BASE}/show/${showId}`);
  await vp.waitForSelector('[data-testid="show-header"] >> text=LIVE', { timeout: 20000 });
  await vp.waitForSelector('[data-testid="vote-open"]', { timeout: 15000 });
  await V.close();
});

await step('End show (press and hold): egress stopped, recording row written, key rotated, broadcast complete, insights computed; post-show lets the artist set visibility', async () => {
  const btn = A.page.locator('[data-testid="end-show"]');
  await btn.scrollIntoViewIfNeeded(); // the board scrolls; End show is in its header
  const box = await btn.boundingBox();
  await A.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await A.page.mouse.down(); await A.page.waitForTimeout(1800); await A.page.mouse.up();
  await A.page.waitForSelector('[data-testid="post-show"]', { timeout: 20000 });
  const s = await q(`select actual_ended_at, ended_by, delivery_state from shows where id = $1`, [showId]);
  assert.ok(s[0].actual_ended_at && s[0].ended_by === 'artist');
  assert.ok((await q(`select ended_at from director_sessions where id = $1`, [showId]))[0]?.ended_at, 'the record of the show\'s decisions is closed with the show');
  const lastPerf = (await q(`select ended_at, ended_by from director_performances where session_id = $1 and n = 2`, [showId]))[0];
  assert.ok(lastPerf.ended_at && lastPerf.ended_by === 'show-end', `a performance still on when the show is ended ends with it, got ${JSON.stringify(lastPerf)}`);
  const bc = await q(`select state, key_rotated_at from broadcasts where show_id = $1`, [showId]);
  assert.equal(bc[0].state, 'complete'); assert.ok(bc[0].key_rotated_at);
  const keys = await q(`select rotated_at, key_enc from identity.stream_keys where broadcast_id = (select id from broadcasts where show_id = $1)`, [showId]);
  assert.ok(keys[0].rotated_at && keys[0].key_enc === 'rotated', 'stream key rotated away');
  const rec = await q(`select id, training_copy_path, training_allowed, visibility from recordings where show_id = $1`, [showId]);
  assert.equal(rec.length, 1); assert.ok(rec[0].training_copy_path, 'training copy kept because the choice is on');
  const ins = await q(`select peak_viewers, votes_cast from show_insights where show_id = $1`, [showId]);
  assert.equal(ins.length, 1);
  const audit = await q(`select action from audit.audit_log where subject_type = 'broadcast' and action in ('broadcast.ended', 'stream_key.rotated') and subject_id = (select id::text from broadcasts where show_id = $1)`, [showId]);
  assert.equal(audit.length, 2);
  // The recording card asks the server whether the recording is ready (lib/pipeline/showRecording.js) and, when it is, offers to play it and asks who can see it.
  await A.page.waitForSelector('[data-testid="recording-card"][data-state="ready"]', { timeout: 15000 });
  assert.equal(await A.page.locator('[data-testid="recording-line"]').innerText(), 'Recording ready');
  assert.equal(await A.page.locator('[data-testid="recording-watch"]').count(), 1, 'it can be played back from here');
  assert.equal(await A.page.locator('[data-testid="vis-private"]').getAttribute('aria-pressed'), 'true', 'private until the artist says otherwise');
  await A.page.click('[data-testid="vis-public"]');
  await A.page.waitForTimeout(800);
  assert.equal((await q(`select visibility from recordings where show_id = $1`, [showId]))[0].visibility, 'public');
  // Made public, the recording is offered to anyone who opens the ended show (app/api/viewer/show/[id]): by its id only.
  const seen = await A.page.evaluate(async (id) => (await fetch(`/api/viewer/show/${id}`, { cache: 'no-store' })).json(), showId);
  assert.ok(seen.replay && seen.replay.id === rec[0].id && Object.keys(seen.replay).sort().join() === 'duration_ms,id', `the viewer's end card can offer the recording, got ${JSON.stringify(seen.replay)}`);
  assert.ok(!JSON.stringify(seen.replay).includes('recordings/'), 'no path to the file');
  // The whole show's cuts, to mark good or bad (components/artist/CutReview.jsx).
  await A.page.click('[data-testid="cut-review-open"]');
  await A.page.waitForSelector('[data-testid="cut-review-row-0"]', { timeout: 10000 });
  const rows = await A.page.locator('[data-testid^="cut-review-row-"]').count();
  const cutsLogged = (await q(`select count(*)::int as n from director_decisions where session_id = $1 and payload->>'type' = 'programme' and payload->'cut'->>'to' is not null`, [showId]))[0].n;
  assert.equal(rows, cutsLogged, 'every cut of the show is listed, and nothing that is not a cut');
  assert.equal(await A.page.locator('[data-testid^="cut-review-bad-"][aria-pressed="true"]').count(), 1, 'the one marked bad during the show is shown as marked');
  const before = (await q(`select count(*)::int as n from director_feedback where session_id = $1`, [showId]))[0].n;
  await A.page.click('[data-testid="cut-review-good-0"]');
  await A.page.waitForFunction(() => document.querySelector('[data-testid="cut-review-good-0"]')?.getAttribute('aria-pressed') === 'true');
  assert.equal((await q(`select count(*)::int as n from director_feedback where session_id = $1`, [showId]))[0].n, before + 1, 'marking a cut after the show writes a verdict');
});

await step('Clip: the editor asks the server to cut; with no file to cut from it says so and saves nothing', async () => {
  // The local stack has no file storage, so the cut itself is proved in
  // tests/clips.test.mjs; here the screen, the route and the refusal are.
  await A.page.goto(`${BASE}/artist/clips/new`);
  await A.page.waitForSelector('[data-testid="clip-editor"]', { timeout: 20000 });
  await A.page.fill('input[placeholder="Say what this moment is"]', 'That chorus');
  await A.page.click('[data-testid="save-clip"]');
  await A.page.waitForSelector('text=Could not save the clip', { timeout: 30000 });
  const clips = await q(`select count(*)::int as n from clips where artist_id = $1 and title = 'That chorus'`, [amaId]);
  assert.equal(clips[0].n, 0, 'no row without a file');
});

await step('Versus: Perform while the other is on stage asks; Hand over the stage switches the view for both consoles and the viewer', async () => {
  const versusId = (await q(`select id from shows where room_name = 'synth-live-versus'`))[0].id;
  const K = await artistContext('synth-kofi@synthetic.loudentify.invalid'); // artist A of the seeded Versus show
  const B = await artistContext('synth-nia@synthetic.loudentify.invalid');  // artist B
  await K.page.goto(`${BASE}/artist/console/${versusId}`);
  await B.page.goto(`${BASE}/artist/console/${versusId}`);
  await K.page.waitForSelector('[data-testid="versus-controls"]', { timeout: 20000 });
  await B.page.waitForSelector('[data-testid="versus-controls"]', { timeout: 20000 });
  // seeded view is a_performing: Kofi (A) on stage; Nia (B) asks
  await B.page.click('[data-testid="perform"]');
  await B.page.waitForSelector('[data-testid="asking"]', { timeout: 10000 });
  await K.page.waitForSelector('[data-testid="stage-request"]', { timeout: 10000 });
  await K.page.click('[data-testid="handover"]');
  await K.page.waitForTimeout(1000);
  assert.equal((await q(`select versus_view from shows where id = $1`, [versusId]))[0].versus_view, 'b_performing');
  await B.page.waitForSelector('[data-testid="perform"][aria-pressed="true"]', { timeout: 10000 });
  const req = await q(`select state from stage_requests where show_id = $1 order by created_at desc limit 1`, [versusId]);
  assert.equal(req[0].state, 'accepted');
  const audit = await q(`select count(*)::int as n from audit.audit_log where subject_id = $1 and action in ('show.stage_requested', 'show.stage_request_accepted')`, [versusId]);
  assert.equal(audit[0].n, 2);
  // Conversation is immediate
  await K.page.click('button:has-text("Conversation")');
  await K.page.waitForTimeout(800);
  assert.equal((await q(`select versus_view from shows where id = $1`, [versusId]))[0].versus_view, 'conversation');
  await B.ctx.close(); await K.ctx.close();
});

await step('Settings: the hub with the phone\'s three groups, Devices (this computer\'s camera and sound card, paired devices, Add camera), and the account page', async () => {
  // Korey, 7 Dec: "There should also be a settings navigation and button
  // just like we have on the app, only that the web apps should be more
  // robust and be able to manage connected device as well."
  await A.page.goto(`${BASE}/settings`);
  await A.page.waitForSelector('[data-testid="settings-hub"]', { timeout: 20000 });
  for (const s of ['stage', 'account', 'help']) await A.page.waitForSelector(`[data-testid="settings-section-${s}"]`);
  assert.deepEqual(await A.page.locator('[data-testid="settings-section-stage"] [data-testid^="settings-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('href'))), ['/settings/devices', '/settings/audio', '/settings/direction', '/artist/kit-check', '/settings/account#youtube']);
  await A.page.waitForSelector('[data-testid="settings-value-direction"]');
  assert.match(await A.page.locator('[data-testid="settings-value-direction"]').innerText(), /^(Auto|Manual cuts only)$/);
  assert.equal((await A.page.locator('.sidebar-item.active').allTextContents()).join(',').trim(), 'SETTINGS', 'Settings is in the navigation and lit');

  // Devices: nothing is on until Test is pressed; then the picture, the level, and names in the lists.
  await A.page.click('[data-testid="settings-row-devices"]');
  await A.page.waitForSelector('[data-testid="settings-devices"]', { timeout: 20000 });
  assert.equal(await A.page.locator('[data-testid="devices-preview"]').evaluate((v) => !!v.srcObject), false, 'the camera is not turned on by opening the page');
  await A.page.click('[data-testid="devices-test"]');
  await A.page.waitForFunction(() => { const v = document.querySelector('[data-testid="devices-preview"]'); return v && v.srcObject && v.videoWidth > 0; }, null, { timeout: 15000 });
  await A.page.waitForFunction(() => document.querySelector('[data-testid="devices-mic"]')?.options.length >= 1 && document.querySelector('[data-testid="devices-camera"]')?.options.length >= 1);
  await A.page.waitForFunction(() => Number(document.querySelector('[data-testid="devices-meter"]')?.getAttribute('aria-valuenow')) > 0, null, { timeout: 15000 });
  // choosing a microphone is kept on this browser, where Kit Check and the show read it
  const micIds = await A.page.locator('[data-testid="devices-mic"] option').evaluateAll((os) => os.map((o) => o.value));
  const pick = micIds[micIds.length - 1];
  await A.page.selectOption('[data-testid="devices-mic"]', pick);
  assert.equal(await A.page.evaluate(() => JSON.parse(localStorage.getItem('loud.deviceChoice.v1') || '{}').micId), pick);
  await A.page.click('[data-testid="devices-test"]');
  await A.page.waitForFunction(() => !document.querySelector('[data-testid="devices-preview"]').srcObject);

  // Paired devices. This server has no camera service, so the list says it
  // could not be read; with one it is the list or "No devices are paired".
  await A.page.waitForFunction(() => document.querySelector('[data-testid="devices-list"], [data-testid="devices-empty"], [data-testid="devices-degraded"]') || /could not read your paired devices/i.test(document.querySelector('[data-testid="devices-paired"]')?.textContent || ''), null, { timeout: 15000 });
  if (await A.page.locator('[data-testid="devices-add"]').count()) {
    await A.page.click('[data-testid="devices-add"]');
    await A.page.waitForFunction(() => document.querySelector('[data-testid="devices-add-panel-code"]') || document.querySelector('[data-testid="devices-add-panel-error"]'));
    await A.page.click('[data-testid="devices-add-panel-done"]');
  }
  assert.match(new URL(A.page.url()).pathname, /^\/settings\/devices$/);

  // Kit Check points here, and the account form has moved one level down.
  await A.page.goto(`${BASE}/settings/account`);
  await A.page.waitForSelector('[data-testid="account-back"]', { timeout: 20000 });
  await A.page.waitForSelector('[data-testid="youtube-settings"]');
  // where YouTube sends an artist back to after connecting a channel
  await A.page.goto(`${BASE}/settings?youtube=connected`);
  await A.page.waitForURL(/\/settings\/account\?youtube=connected$/);
});

await step('Settings, Audio: the vocal settings the phone saves, changed here, saved to the same record and audited; Kit Check\'s chain takes them', async () => {
  // Korey, 7 Dec: "Every thing should be functioning properly and in
  // sync with the mobile app and the staging data base."
  await A.page.goto(`${BASE}/settings/audio`);
  await A.page.waitForSelector('[data-testid="settings-audio"]', { timeout: 20000 });
  assert.equal(await A.page.locator('[data-testid="audio-preset-line"]').innerText(), 'Using the tested preset.');
  assert.equal(await A.page.locator('[data-testid="audio-meter"]').getAttribute('aria-valuenow'), '0', 'the microphone is not opened by opening the page');
  await A.page.click('[data-testid="audio-up-inputDb"]');
  await A.page.click('[data-testid="audio-up-inputDb"]');
  await A.page.click('[data-testid="audio-effects"]');
  assert.equal(await A.page.locator('[data-testid="audio-value-inputDb"]').innerText(), '1.0 dB');
  await A.page.waitForSelector('[data-testid="audio-save-state"]:has-text("Saved")', { timeout: 10000 });
  const row = await q(`select settings from audio_settings where artist_id = $1`, [amaId]);
  assert.equal(row.length, 1);
  assert.equal(row[0].settings.inputDb, 1); assert.equal(row[0].settings.effectsOn, true);
  const audit = await q(`select count(*)::int as n from audit.audit_log where action = 'audio.settings_changed' and subject_id = $1`, [amaId]);
  assert.ok(audit[0].n >= 1, 'the change left an audit trace');
  // heard as it is set: the show's own chain on this microphone
  await A.page.click('[data-testid="audio-listen"]');
  await A.page.waitForFunction(() => Number(document.querySelector('[data-testid="audio-meter"]')?.getAttribute('aria-valuenow')) > 0, null, { timeout: 15000 });
  await A.page.click('[data-testid="audio-listen"]');
  // it is still there after a reload, and the hub says so
  await A.page.reload();
  await A.page.waitForSelector('[data-testid="audio-reset"]', { timeout: 20000 });
  assert.equal(await A.page.locator('[data-testid="audio-value-inputDb"]').innerText(), '1.0 dB');
  await A.page.goto(`${BASE}/settings`);
  await A.page.waitForSelector('[data-testid="settings-value-audio"]:has-text("Your settings, effects on")', { timeout: 20000 });
  // Kit Check builds a chain and tunes it to what was saved: the desk opens with effects on
  await A.page.goto(`${BASE}/artist/kit-check`);
  await A.page.waitForSelector('[data-testid="kit-check"]', { timeout: 20000 });
  for (let i = 0; i < 3; i += 1) await A.page.click('[data-testid="kit-next"]');
  await A.page.waitForSelector('[data-testid="kit-sound-desk"] >> text=/EFFECTS ON/i', { timeout: 15000 });
  // back to the preset, so the steps after this one run as they always have
  await A.page.goto(`${BASE}/settings/audio`);
  await A.page.waitForSelector('[data-testid="audio-reset"]', { timeout: 20000 });
  await A.page.click('[data-testid="audio-reset"]');
  await A.page.click('[data-testid="audio-effects"]');
  await A.page.waitForSelector('[data-testid="audio-save-state"]:has-text("Saved")', { timeout: 10000 });
  const after = await q(`select settings from audio_settings where artist_id = $1`, [amaId]);
  assert.equal(after[0].settings.inputDb, 0); assert.equal(after[0].settings.effectsOn, false);
});

await step('Earnings and insights screens load for the artist', async () => {
  await A.page.goto(`${BASE}/artist/earnings`);
  await A.page.waitForSelector('[data-testid="earnings"] >> text=72.5%', { timeout: 20000 });
  await A.page.goto(`${BASE}/artist/insights`);
  await A.page.waitForSelector('[data-testid="insights"]', { timeout: 20000 });
  await A.page.waitForSelector('text=Peak viewers');
  await A.page.goto(`${BASE}/profile`);
  await A.page.waitForSelector('[data-testid="owner-profile"]', { timeout: 20000 });
});

await A.ctx.close();
await browser.close();
await pool.end();
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} artist e2e steps passed`);
if (failed.length) process.exit(1);
