// Runs the website's player for a show watched on Loudentify
// (lib/player/liveRoom.js) in a real browser against a pretend LiveKit,
// with the browser's own rule about sound switched on.
//
// Korey, 2 Dec: "the viewer should only receive the final product, not
// all 3 cameras at once." So the first thing looked at here is what a
// viewer is being SENT: one stream, from the audience room, with the
// cuts already in it. Then the things a viewer would notice: a picture,
// "Tap for sound" when the browser says no, the connection dropping and
// coming back by itself. Then what happens when the final product is
// not there: one camera at a time, and a move to the final product, or
// away from it, with no dark frame.
//
// It is not LiveKit and it is not a phone. What it proves is that the
// player does the right thing with what LiveKit tells it. The page that
// composes the final product is walked by program-run.mjs.
//
//   cd scripts/screen-harness && PLAYWRIGHT_PATH=... node liveroom/run.mjs
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const H = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(H, '../out/liveroom'); fs.mkdirSync(OUT, { recursive: true });

await build({
  entryPoints: [path.join(H, 'page.js')], bundle: true, format: 'iife', outfile: path.join(OUT, 'page.bundle.js'), logLevel: 'warning',
  plugins: [{ name: 'fake', setup(b) { b.onResolve({ filter: /^livekit-client$/ }, () => ({ path: path.join(H, 'fake-livekit.js') })); } }],
});
const html = '<!doctype html><meta charset="utf-8"><body style="margin:0;background:#123"><div id="box" style="position:relative;width:360px;height:640px"></div><script src="/page.bundle.js"></script>';
const server = http.createServer((req, res) => {
  if (req.url === '/page.bundle.js') { res.setHeader('content-type', 'text/javascript'); res.end(fs.readFileSync(path.join(OUT, 'page.bundle.js'))); return; }
  res.setHeader('content-type', 'text/html'); res.end(html);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

const problems = [];
const expect = (ok, msg) => { if (!ok) problems.push(`EXPECT FAILED: ${msg}`); };
const browser = await chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
const newPage = async (scene) => {
  const page = await browser.newPage({ viewport: { width: 400, height: 700 } });
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 300)}`); });
  await page.goto(`${base}#${encodeURIComponent(JSON.stringify(scene))}`);
  return page;
};
// What is on screen, as the stage itself reports it (programStage.js debug()): one entry per picture.
const shown = (page) => page.evaluate(() => (globalThis.__src.debug()?.layers || []).filter((l) => l.shown).map((l) => ({ camera: l.shown, left: `${l.rect.x * 100}%`, top: `${l.rect.y * 100}%`, width: `${l.rect.w * 100}%`, height: `${l.rect.h * 100}%`, z: l.role === 'corner' ? '1' : '0', live: l.live, graded: l.graded })));
const notice = (page) => page.evaluate(() => { const n = document.querySelector('#box [role="status"]'); return n && n.style.display !== 'none' ? n.textContent : ''; });
const soundButton = (page) => page.evaluate(() => { const b = document.querySelector('#box button'); return Boolean(b) && b.style.display !== 'none'; });
const sounds = (page) => page.evaluate(() => [...document.querySelectorAll('#box audio')].map((a) => ({ who: a.dataset.sound, muted: a.muted, paused: a.paused })));
const SHOW = { id: 'show-1', room_name: 'show-abc', performance_mode: 'solo', active_performer_slot: 'a', actual_started_at: new Date(Date.now() - 60000).toISOString() };
const ROOM = 'show-abc'; const AUD = 'show-abc-audience'; const PROG = 'program-show-abc';
const STAGE = [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', {}], ['camfeed-a-side-3', {}]];
const PROGRAMME = [[PROG, { mic: true, program: ROOM }]];

// The pretend cameras are flat colours: main teal (46,196,182), close
// red (231,29,54), side purple (106,76,147). The pretend final product
// is the colour of whichever camera the show's note says is on air. The
// stage's background is ink (1,22,39). "Dark" means ink, or nothing.
const TEAL = [46, 196, 182]; const RED = [231, 29, 54]; const PURPLE = [106, 76, 147];
const near = (c, want, tol = 28) => Boolean(c) && c.every((v, k) => Math.abs(v - want[k]) <= tol);
const dark = (c) => !c || (c[0] < 30 && c[1] < 45 && c[2] < 60);
const sample = (page) => page.evaluate(() => globalThis.__src.sample(0));
const debug = (page) => page.evaluate(() => globalThis.__src.debug());
const world = (page, fn, ...args) => page.evaluate(([name, a]) => globalThis.__world[name](...a), [fn, args]);
const record = (page) => page.evaluate(() => { globalThis.__samples = []; const loop = () => { if (!globalThis.__samples) return; globalThis.__samples.push({ t: performance.now(), c: globalThis.__src.sample(0), on: (globalThis.__src.debug()?.layers || [])[0]?.shown || null }); requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
const stop = (page) => page.evaluate(() => { const s = globalThis.__samples; globalThis.__samples = null; return s; });
const darkOnes = (run) => JSON.stringify(run.filter((s) => dark(s.c)).slice(0, 3).map((s) => s.c));

// ── the final product: what every viewer normally gets ────────
{
  const page = await newPage({ show: SHOW, rooms: { [ROOM]: STAGE, [AUD]: PROGRAMME } });
  // Nothing is asked of the page until the sound has been tried: asking
  // counts as a touch, and the point is what happens without one.
  await page.waitForTimeout(1300);
  const untouched = { button: await soundButton(page), sounds: await sounds(page) };

  // What this viewer is being sent.
  expect((await world(page, 'openIn', AUD)) === 1 && (await world(page, 'openIn', ROOM)) === 0, 'final product: the viewer is in the audience room and not in the room the cameras are in');
  expect(JSON.stringify(await world(page, 'taking', AUD)) === JSON.stringify([PROG]), `final product: one picture is being sent, got ${JSON.stringify(await world(page, 'taking', AUD))}`);
  expect(JSON.stringify(await world(page, 'taking', AUD, 'audio')) === JSON.stringify([PROG]), 'final product: and one sound');
  const asks = await page.evaluate(() => globalThis.__world.asks);
  expect(asks.length === 1 && asks[0].mode === 'program' && /^viewer-/.test(asks[0].identity), `final product: it asked the server once where to watch, got ${JSON.stringify(asks)}`);

  let v = await shown(page);
  expect(v.length === 1 && v[0].camera === PROG && v[0].live, `final product: it is on screen and moving, got ${JSON.stringify(v)}`);
  expect(v[0]?.width === '100%' && v[0]?.height === '100%' && !v[0]?.graded, 'final product: filling the frame, with nothing put on it here');
  expect(near(await sample(page), TEAL), `final product: showing the main camera, got ${JSON.stringify(await sample(page))}`);
  expect((await notice(page)) === '', `final product: nothing is written over a picture, got "${await notice(page)}"`);
  expect((await page.evaluate(() => globalThis.__states)).includes('playing'), 'final product: it reports playing, so the viewer is counted');
  expect((await page.evaluate(() => globalThis.__src.positionMs())) >= 60000, 'final product: where the viewer is in the show comes from when it started');

  // Sound. The frame asked for it a moment after mounting, with nobody
  // having touched the page.
  let s = untouched.sounds;
  expect(s.length === 1 && s[0].who === PROG, `sound: the show's sound is there, got ${JSON.stringify(s)}`);
  expect(untouched.button, 'sound: the browser said no, so "Tap for sound" is offered');
  expect(s[0]?.muted === true, `sound: and meanwhile it is kept running silently, not left half on, got ${JSON.stringify(s)}`);
  await page.screenshot({ path: path.join(OUT, '1-tap-for-sound.png') });
  await page.mouse.click(200, 300);        // any touch, anywhere
  await page.waitForTimeout(500);
  expect(!(await soundButton(page)), 'sound: one touch anywhere and the button is gone');
  s = await sounds(page);
  expect(s[0] && !s[0].muted && !s[0].paused, `sound: and the show is heard, got ${JSON.stringify(s)}`);

  // The artist cuts, again and again. The cut is made upstream: the
  // viewer's player is sent nothing new and asks for nothing.
  await record(page);
  for (const [k, cut] of ['close', 'side', 'main', 'close', 'main', 'side', 'close', 'main'].entries()) { await world(page, 'note', ROOM, { cut, seq: k + 1, cutSeq: k + 1 }); await page.waitForTimeout(160); }
  await page.waitForTimeout(200);
  let run = await stop(page);
  expect(run.length > 40, `cuts: enough frames were looked at (${run.length})`);
  expect(run.every((x) => !dark(x.c)), `cuts: no frame is dark, got ${darkOnes(run)}`);
  expect(run.every((x) => near(x.c, TEAL) || near(x.c, RED) || near(x.c, PURPLE)), 'cuts: every frame is one camera or another, never a mix');
  expect(run.some((x) => near(x.c, RED)) && run.some((x) => near(x.c, PURPLE)), 'cuts: and the cuts are seen');
  expect(run.every((x) => x.on === PROG), 'cuts: on the one stream throughout');
  const d = await debug(page);
  expect(d.cuts === 0 && d.feeds.length === 1, `cuts: the player itself cut nothing and holds one picture, got cuts ${d.cuts}, feeds ${JSON.stringify(d.feeds)}`);
  expect((await page.evaluate(() => globalThis.__world.mostVideo)) === 1, 'cuts: one picture was the most it was ever sent');
  expect((await world(page, 'openIn', ROOM)) === 0, 'cuts: and it never went near the cameras');

  // A short drop that LiveKit mends itself.
  await page.evaluate(() => globalThis.__world.rooms.at(-1).emit('reconnecting'));
  await page.waitForTimeout(150);
  expect((await notice(page)) === 'Reconnecting', `short drop: it says Reconnecting, got "${await notice(page)}"`);
  await page.evaluate(() => globalThis.__world.rooms.at(-1).emit('reconnected'));
  await page.waitForTimeout(150);
  expect((await notice(page)) === '', 'short drop: and stops saying it when it is back');

  // A long drop: LiveKit gives up. Nobody touches anything.
  const roomsBefore = await page.evaluate(() => globalThis.__world.rooms.length);
  const asksBefore = await page.evaluate(() => globalThis.__world.asks.length);
  await page.evaluate(() => { globalThis.__world.down = true; const r = globalThis.__world.rooms.at(-1); r.open = false; r.emit('disconnected', 'signal lost'); });
  await page.waitForTimeout(2500);
  expect((await notice(page)) === 'Reconnecting', `long drop: it says Reconnecting, got "${await notice(page)}"`);
  expect(!dark(await sample(page)), 'long drop: with the last picture still behind the words, not a dark space');
  expect((await page.evaluate(() => document.querySelectorAll('#box button').length)) === 1 && !(await soundButton(page)), 'long drop: there is no button to press to get the show back');
  await page.screenshot({ path: path.join(OUT, '2-reconnecting.png') });
  // The network returns. The browser says so, and the player does not wait out its timer.
  await page.evaluate(() => { globalThis.__world.down = false; window.dispatchEvent(new Event('online')); });
  await page.waitForTimeout(900);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === PROG && v[0].live, `long drop: the picture is back by itself, got ${JSON.stringify(v)}`);
  expect((await notice(page)) === '', 'long drop: and the message is gone');
  s = await sounds(page);
  expect(s.length === 1 && !s[0].muted && !s[0].paused, `long drop: and the sound is back without another touch, got ${JSON.stringify(s)}`);
  expect((await page.evaluate(() => globalThis.__world.rooms.length)) > roomsBefore && (await page.evaluate(() => globalThis.__world.asks.length)) > asksBefore, 'long drop: it asked again where to watch and joined again');
  const open = await page.evaluate(() => globalThis.__world.rooms.filter((r) => r.open).length);
  expect(open === 1, `long drop: exactly one connection is open afterwards, got ${open}`);

  // Leaving: nothing left behind, and nothing still trying.
  await page.evaluate(() => globalThis.__src.destroy());
  await page.waitForTimeout(300);
  const left = await page.evaluate(() => ({ inBox: document.querySelectorAll('#box *').length, open: globalThis.__world.rooms.filter((r) => r.open).length, rooms: globalThis.__world.rooms.length, asks: globalThis.__world.asks.length }));
  expect(left.inBox === 0 && left.open === 0, `leaving: nothing left on the page and no connection open, got ${JSON.stringify(left)}`);
  await page.evaluate(() => { globalThis.__world.down = true; });
  await page.waitForTimeout(1500);
  expect((await page.evaluate(() => globalThis.__world.rooms.length)) === left.rooms && (await page.evaluate(() => globalThis.__world.asks.length)) === left.asks, 'leaving: and it has stopped trying');
  await page.close();
}

// ── a show starting: early viewers, then the final product arrives ──
{
  const page = await newPage({ show: SHOW, rooms: { [ROOM]: STAGE, [AUD]: [] } });
  await page.waitForTimeout(1300);
  await page.mouse.click(200, 300);
  await page.waitForTimeout(300);
  expect((await world(page, 'openIn', ROOM)) === 1 && (await world(page, 'openIn', AUD)) === 0, 'starting: with no final product yet, the viewer is in the show\'s own room');
  expect(JSON.stringify(await world(page, 'taking', ROOM)) === JSON.stringify(['contestant-a-1']), `starting: and is sent ONE camera, the one on air, of the three there, got ${JSON.stringify(await world(page, 'taking', ROOM))}`);
  expect(JSON.stringify(await world(page, 'taking', ROOM, 'audio')) === JSON.stringify(['contestant-a-1']), 'starting: with the artist\'s sound');
  expect(near(await sample(page), TEAL) && (await notice(page)) === '', 'starting: it is on screen');
  let s = await sounds(page);
  expect(s.length === 1 && s[0].who === 'contestant-a-1' && !s[0].muted, `starting: and heard, got ${JSON.stringify(s)}`);

  // The recorder comes up. The player asks every few seconds while a show is starting.
  await record(page);
  await world(page, 'add', AUD, PROG, { mic: true, program: ROOM });
  await page.waitForTimeout(6500);
  const run = await stop(page);
  let v = await shown(page);
  expect(v.length === 1 && v[0].camera === PROG && v[0].live, `starting: the viewer is moved to the final product by itself, got ${JSON.stringify(v)}`);
  expect(run.every((x) => !dark(x.c)), `starting: with no dark frame on the way (${run.length} frames), got ${darkOnes(run)}`);
  { const first = run.findIndex((x) => x.on === PROG); expect(first > 0 && run.slice(first).every((x) => x.on === PROG), 'starting: and once moved it does not flick back'); }
  expect((await world(page, 'openIn', ROOM)) === 0 && (await world(page, 'openIn', AUD)) === 1, 'starting: the cameras\' room is left once the final product is on screen');
  s = await sounds(page);
  expect(s.length === 1 && s[0].who === PROG && !s[0].muted && !s[0].paused, `starting: one sound, the final product's, without another touch, got ${JSON.stringify(s)}`);
  expect((await notice(page)) === '', 'starting: and nothing was written over it');
  const checks = (await page.evaluate(() => globalThis.__world.asks)).filter((a) => a.check).length;
  expect(checks >= 1 && checks <= 2, `starting: it asked after the final product a sensible number of times (${checks})`);
  // It stops asking once it has it.
  const asked = await page.evaluate(() => globalThis.__world.asks.length);
  await page.waitForTimeout(5600);
  expect((await page.evaluate(() => globalThis.__world.asks.length)) === asked, 'starting: and stops asking once it has it');
  await page.close();
}

// ── no final product at all: one camera at a time ─────────────
{
  const page = await newPage({ show: SHOW, rooms: { [ROOM]: STAGE, [AUD]: [] } });
  await page.waitForTimeout(1300);
  expect(near(await sample(page), TEAL), 'fallback: it starts on the main camera');
  let d = await debug(page);
  expect(d.feeds.length === 1, `fallback: one picture is held, not every camera in the show, got ${JSON.stringify(d.feeds)}`);

  // A cut. The camera cut to is asked for; the one on air stays on
  // screen until the new one has a frame; then the old one is let go.
  await record(page);
  await page.waitForTimeout(150);
  await world(page, 'note', ROOM, { cut: 'close', seq: 1, cutSeq: 1 });
  await page.waitForTimeout(700);
  let run = await stop(page);
  expect(run.every((x) => !dark(x.c)), `fallback cut: no frame is dark, got ${darkOnes(run)}`);
  expect(run.every((x) => near(x.c, TEAL) || near(x.c, RED)), 'fallback cut: every frame is one camera or the other');
  expect(near(run.at(-1).c, RED), 'fallback cut: and it ends on the close camera');
  expect(JSON.stringify(await world(page, 'taking', ROOM)) === JSON.stringify(['camfeed-a-close-2']), `fallback cut: the camera cut away from is let go, got ${JSON.stringify(await world(page, 'taking', ROOM))}`);
  // Several more.
  await record(page);
  for (const [k, cut] of ['side', 'main', 'close', 'side'].entries()) { await world(page, 'note', ROOM, { cut, seq: 2 + k, cutSeq: 2 + k }); await page.waitForTimeout(450); }
  run = await stop(page);
  expect(run.every((x) => !dark(x.c)), `fallback cuts: no frame is dark in ${run.length} frames, got ${darkOnes(run)}`);
  expect(near(run.at(-1).c, PURPLE), 'fallback cuts: and it is on the last camera asked for');
  expect((await page.evaluate(() => globalThis.__world.mostVideo)) <= 2, `fallback cuts: never more than two pictures at once, and those only for the moment of a cut, got ${await page.evaluate(() => globalThis.__world.mostVideo)}`);
  expect((await world(page, 'taking', ROOM)).length === 1, 'fallback cuts: one picture when settled');
  // Cuts faster than a camera can arrive: it still ends on the right one.
  for (const [k, cut] of ['main', 'close', 'main', 'side', 'close'].entries()) { await world(page, 'note', ROOM, { cut, seq: 10 + k, cutSeq: 10 + k }); await page.waitForTimeout(40); }
  await page.waitForTimeout(700);
  expect(near(await sample(page), RED) && (await world(page, 'taking', ROOM)).length === 1, `fallback fast cuts: on the last camera asked for, holding one picture, got ${JSON.stringify(await sample(page))} ${JSON.stringify(await world(page, 'taking', ROOM))}`);
  expect((await page.evaluate(() => globalThis.__world.mostVideo)) <= 3, 'fallback fast cuts: and never the whole stage');

  // The look and the transition still reach a viewer on the fallback.
  await world(page, 'note', ROOM, { cut: 'close', seq: 20, cutSeq: 14, looks: { close: { lut: 'mono', strength: 1 } } });
  await page.waitForTimeout(450);
  let c = await sample(page);
  d = await debug(page);
  expect(d.layers[0].graded && c && Math.abs(c[0] - c[1]) < 10 && Math.abs(c[1] - c[2]) < 10, `fallback look: the close camera is black and white, got ${JSON.stringify(c)}`);
  await world(page, 'note', ROOM, { cut: 'close', seq: 21, cutSeq: 14, transition: { type: 'fade', durationMs: 500 } });
  await page.waitForTimeout(150);
  await record(page);
  await world(page, 'note', ROOM, { cut: 'main', seq: 22, cutSeq: 15, transition: { type: 'fade', durationMs: 500 } });
  await page.waitForTimeout(1100);
  run = await stop(page);
  expect(run.every((x) => !dark(x.c)) && near(run.at(-1).c, TEAL), `fallback fade: no dark frame, ending on the main camera, got ${JSON.stringify(run.at(-1).c)}`);
  { const mixes = run.filter((x) => !near(x.c, TEAL, 20) && !near(x.c, RED, 20)); expect(mixes.length >= 3, `fallback fade: with frames part way between the two (${mixes.length} of ${run.length})`); }
  expect((await world(page, 'taking', ROOM)).length === 1, 'fallback fade: and the camera faded from is let go afterwards');

  // The camera on air dies. Its last frame stays until the main camera has one.
  await world(page, 'note', ROOM, { cut: 'close', seq: 30, cutSeq: 16 });
  await page.waitForTimeout(600);
  await record(page);
  await world(page, 'remove', ROOM, 'camfeed-a-close-2');
  await page.waitForTimeout(700);
  run = await stop(page);
  expect(run.every((x) => !dark(x.c)), `camera lost: its last frame is held, no dark frame, got ${darkOnes(run)}`);
  let v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && v[0].live, `camera lost: then the main camera, got ${JSON.stringify(v)}`);
  expect((await notice(page)) === '', 'camera lost: and no message, because there is a picture');

  // The artist's phone drops out of the room but the viewer is still in it.
  await world(page, 'remove', ROOM, 'camfeed-a-side-3');
  await world(page, 'remove', ROOM, 'contestant-a-1');
  await page.waitForTimeout(300);
  expect((await notice(page)).startsWith('Waiting for the artist'), `artist gone: it says it is waiting, got "${await notice(page)}"`);
  await world(page, 'add', ROOM, 'contestant-a-1', { mic: true });
  await page.waitForTimeout(500);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && v[0].live && (await notice(page)) === '', `artist back: the picture returns when they do, got ${JSON.stringify(v)} "${await notice(page)}"`);
  await page.close();
}

// ── the final product stops in the middle of a show ───────────
{
  const page = await newPage({ show: SHOW, rooms: { [ROOM]: STAGE, [AUD]: PROGRAMME }, metadata: { [ROOM]: JSON.stringify({ cut: 'close', seq: 1, cutSeq: 1 }) } });
  await page.waitForTimeout(1300);
  await page.mouse.click(200, 300);
  await page.waitForTimeout(300);
  expect(near(await sample(page), RED) && (await shown(page))[0]?.camera === PROG, 'stopped: watching the final product, on the close camera');
  await record(page);
  await world(page, 'remove', AUD, PROG);
  await page.waitForTimeout(600);
  expect((await notice(page)) === 'Reconnecting', `stopped: it says Reconnecting over the last picture, got "${await notice(page)}"`);
  await page.waitForTimeout(2200);
  const run = await stop(page);
  expect(run.every((x) => !dark(x.c)), `stopped: no dark frame while it changes over (${run.length} frames), got ${darkOnes(run)}`);
  const v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'camfeed-a-close-2' && v[0].live, `stopped: the viewer is on the camera that is on air, got ${JSON.stringify(v)}`);
  expect((await notice(page)) === '', 'stopped: and the words are gone');
  expect((await world(page, 'openIn', AUD)) === 0 && (await world(page, 'openIn', ROOM)) === 1 && (await world(page, 'taking', ROOM)).length === 1, 'stopped: in the show\'s own room, sent one camera');
  const s = await sounds(page);
  expect(s.length === 1 && s[0].who === 'contestant-a-1' && !s[0].muted && !s[0].paused, `stopped: the artist is heard, without another touch, got ${JSON.stringify(s)}`);
  expect((await page.evaluate(() => globalThis.__world.asks)).some((a) => a.want === 'direct'), 'stopped: it asked the server for the other way in');
  await page.close();
}

// ── Versus ────────────────────────────────────────────────────
{
  // With the final product: still one stream, however many artists.
  const VS = [['contestant-a-1', { mic: true }], ['contestant-b-2', { mic: true }]];
  let page = await newPage({ show: { ...SHOW, performance_mode: 'versus' }, rooms: { [ROOM]: VS, [AUD]: PROGRAMME }, metadata: { [ROOM]: JSON.stringify({ cut: 'main', versusView: 'conversation' }) } });
  await page.waitForTimeout(1200);
  let v = await shown(page);
  expect(v.length === 1 && v[0].camera === PROG && v[0].width === '100%' && (await world(page, 'taking', AUD)).length === 1, `versus: one stream with both artists already in it, got ${JSON.stringify(v)}`);
  await page.close();
  // Without it: the two pictures the layout needs, and both artists heard.
  page = await newPage({ show: { ...SHOW, performance_mode: 'versus' }, rooms: { [ROOM]: VS, [AUD]: [] }, metadata: { [ROOM]: JSON.stringify({ cut: 'main', versusView: 'conversation' }) } });
  await page.waitForTimeout(1200);
  v = await shown(page);
  expect(v.length === 2 && v[0].camera === 'contestant-a-1' && v[1].camera === 'contestant-b-2', `versus fallback: both artists are on screen, got ${JSON.stringify(v)}`);
  expect(v[0]?.height === '50%' && v[1]?.top === '50%', `versus fallback: one above the other, got ${JSON.stringify(v)}`);
  expect((await sounds(page)).length === 2, 'versus fallback: and both are heard');
  await world(page, 'note', ROOM, { cut: 'main', versusView: 'b_performing' });
  await page.waitForTimeout(400);
  v = await shown(page);
  expect(v.length === 2 && v[0].camera === 'contestant-b-2' && v[0].width === '100%' && v[1].camera === 'contestant-a-1' && v[1].z === '1', `versus fallback: B full, A in the corner on top, got ${JSON.stringify(v)}`);
  await page.screenshot({ path: path.join(OUT, '3-versus-corner.png') });
  await world(page, 'remove', ROOM, 'contestant-b-2');
  await page.waitForTimeout(400);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && v[0].width === '100%', `versus fallback: one artist gone, the other fills the screen, got ${JSON.stringify(v)}`);
  await page.close();
}

await browser.close(); server.close();
console.log(problems.length ? problems.join('\n') : 'ALL GOOD');
console.log(`${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
