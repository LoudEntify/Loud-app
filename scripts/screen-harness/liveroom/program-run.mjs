// Walks the page that composes a show's final product
// (components/ProgramFeedPage.jsx) in a real browser against a pretend
// LiveKit. This is where cuts, looks and transitions are made since
// 2 December (15:00): one place, upstream of every viewer. So this is
// where "no black frame on a cut" is looked at, frame by frame.
//
// It is not LiveKit's recorder. What it proves is that the page it
// loads draws the right thing with what the room tells it.
//
//   cd scripts/screen-harness && PLAYWRIGHT_PATH=... node liveroom/program-run.mjs
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const H = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(H, '../../..');
const OUT = path.join(H, '../out/liveroom'); fs.mkdirSync(OUT, { recursive: true });

const stub = (code) => ({ contents: code, loader: 'js', resolveDir: H });
const rootRequire = createRequire(path.join(REPO, 'package.json'));
await build({
  entryPoints: [path.join(H, 'program-page.jsx')], bundle: true, format: 'iife', outfile: path.join(OUT, 'program.bundle.js'), logLevel: 'warning',
  jsx: 'automatic', loader: { '.js': 'jsx' }, define: { 'process.env.NODE_ENV': '"development"' }, nodePaths: [path.join(REPO, 'node_modules')],
  plugins: [{ name: 'stand-ins', setup(b) {
    b.onResolve({ filter: /^livekit-client$/ }, () => ({ path: path.join(H, 'fake-livekit.js') }));
    b.onResolve({ filter: /^(react|react-dom)(\/.*)?$/ }, (a) => ({ path: rootRequire.resolve(a.path) }));
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'next-navigation', namespace: 'stub' }));
    // What the recorder puts in the address: where the room is, a way in, and the layout.
    b.onLoad({ filter: /^next-navigation$/, namespace: 'stub' }, () => stub('let P = null; export const useSearchParams = () => (P = P || new URLSearchParams({ url: "wss://pretend", token: "t", layout: globalThis.__want?.layout || "solo" }));'));
  } }],
});
const html = '<!doctype html><meta charset="utf-8"><body style="margin:0;background:#123"><div id="root"></div><script src="/program.bundle.js"></script>';
const posted = [];
const server = http.createServer((req, res) => {
  if (req.url === '/program.bundle.js') { res.setHeader('content-type', 'text/javascript'); res.end(fs.readFileSync(path.join(OUT, 'program.bundle.js'))); return; }
  if (req.url.startsWith('/api/health-events')) { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => { try { posted.push(...(JSON.parse(d).events || [])); } catch { /* not ours */ } res.setHeader('content-type', 'application/json'); res.end('{"ok":true}'); }); return; }
  if (req.url.startsWith('/api/')) { res.setHeader('content-type', 'application/json'); res.end('{}'); return; }
  res.setHeader('content-type', 'text/html'); res.end(html);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

const problems = [];
const expect = (ok, msg) => { if (!ok) problems.push(`EXPECT FAILED: ${msg}`); };
// The recorder's browser plays sound without a touch; so does this one.
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const said = new WeakMap();
const newPage = async (scene, size = { width: 360, height: 640 }) => {
  const page = await browser.newPage({ viewport: size });
  const lines = []; said.set(page, lines);
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.on('console', (m) => { lines.push({ t: Date.now(), text: m.text() }); if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
  await page.goto(`${base}#${encodeURIComponent(JSON.stringify(scene))}`);
  return page;
};
const shown = (page) => page.evaluate(() => (globalThis.__src.debug()?.layers || []).filter((l) => l.shown).map((l) => ({ camera: l.shown, left: `${l.rect.x * 100}%`, top: `${l.rect.y * 100}%`, width: `${l.rect.w * 100}%`, height: `${l.rect.h * 100}%`, z: l.role === 'corner' ? '1' : '0', live: l.live })));
const sounds = (page) => page.evaluate(() => [...document.querySelectorAll('audio')].map((a) => ({ who: a.dataset.sound, muted: a.muted, paused: a.paused })));

// ── what the recorder is told, and what is on the picture ─────
{
  const page = await newPage({ people: [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', { mic: true }], ['viewer-zz-1', { camera: true }], ['controller-a-9', { camera: true }]] });
  await page.waitForTimeout(1300);
  const lines = said.get(page).map((l) => l.text);
  expect(lines.filter((l) => l === 'START_RECORDING').length === 1, `ready: the recorder is told once that the page is ready, got ${JSON.stringify(lines.filter((l) => /RECORDING/.test(l)))}`);
  const v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && v[0].live && v[0].width === '100%' && v[0].height === '100%', `ready: the main camera fills the frame, got ${JSON.stringify(v)}`);
  const d = await page.evaluate(() => globalThis.__src.debug());
  expect(d.feeds.length === 2 && d.feeds.every((id) => /^(contestant|camfeed)-/.test(id)), `ready: only the show's cameras are composed, never a viewer or a controller, got ${JSON.stringify(d.feeds)}`);
  const s = await sounds(page);
  expect(s.length === 1 && s[0].who === 'contestant-a-1' && !s[0].muted && !s[0].paused, `sound: the artist's sound is playing and a camera on a stand's is not, got ${JSON.stringify(s)}`);
  // Nothing is written on the picture, and the page is the whole frame.
  const text = await page.evaluate(() => document.querySelector('[data-testid="program-feed"]').innerText.trim());
  expect(text === '', `clean: no words on the picture, got "${text}"`);
  const box = await page.locator('[data-testid="program-feed"]').boundingBox();
  expect(box && box.x === 0 && box.y === 0 && box.width === 360 && box.height === 640, `clean: the picture is the whole page, got ${JSON.stringify(box)}`);
  await page.screenshot({ path: path.join(OUT, 'program-1-solo.png') });
  // The show ends: the room closes, and the recorder is told.
  await page.evaluate(() => globalThis.__world.rooms.at(-1).emit('disconnected', 'room closed'));
  await page.waitForTimeout(100);
  expect(said.get(page).some((l) => l.text === 'END_RECORDING'), 'end: the recorder is told the show is over');
  await page.waitForTimeout(5200);   // the page reports what it saw every five seconds
  expect(posted.some((e) => e.event_type === 'program_feed_ready' && e.role === 'egress' && e.show_id === 'show-abc' && e.detail?.cameras === 2), `telemetry: it reports that it was ready and how many cameras it had, got ${JSON.stringify(posted.map((e) => [e.event_type, e.show_id, e.detail?.cameras]))}`);
  await page.close();
}

// ── nobody is on stage yet ────────────────────────────────────
{
  const page = await newPage({ people: [] });
  await page.waitForTimeout(1500);
  expect(!said.get(page).some((l) => l.text === 'START_RECORDING'), 'empty: it does not say ready before there is a picture (it would after ten seconds, so a stream always starts)');
  await page.evaluate(() => { const p = globalThis.__person('contestant-a-1', { mic: true }); const r = globalThis.__world.rooms.at(-1); globalThis.__world.people.push(p); r._arrive(p); });
  await page.waitForTimeout(600);
  expect(said.get(page).some((l) => l.text === 'START_RECORDING'), 'empty: and says so when the artist arrives');
  const v = await shown(page);
  expect(v.length === 1 && v[0].live, `empty: with the artist on screen, got ${JSON.stringify(v)}`);
  await page.close();
}

// ── cuts, looks and transitions (2 Dec) ───────────────────────
// The pretend cameras are flat colours: main teal (46,196,182), close
// red (231,29,54), side purple (106,76,147). The stage's background is
// ink (1,22,39). "Black" here means ink, or nothing to read.
const TEAL = [46, 196, 182]; const RED = [231, 29, 54];
const near = (c, want, tol = 28) => Boolean(c) && c.every((v, k) => Math.abs(v - want[k]) <= tol);
const dark = (c) => !c || (c[0] < 30 && c[1] < 45 && c[2] < 60);
const setNote = (page, note) => page.evaluate((n) => { const r = globalThis.__world.rooms.at(-1); r.metadata = JSON.stringify(n); r.emit('roomMetadataChanged'); }, note);
const record = (page) => page.evaluate(() => { globalThis.__samples = []; const loop = () => { if (!globalThis.__samples) return; globalThis.__samples.push({ t: performance.now(), c: globalThis.__src.sample(0), d: globalThis.__src.debug() }); requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
const stop = (page) => page.evaluate(() => { const s = globalThis.__samples; globalThis.__samples = null; return s; });
{
  const page = await newPage({ people: [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', {}], ['camfeed-a-side-3', {}]] });
  await page.waitForTimeout(1300);
  expect(near(await page.evaluate(() => globalThis.__src.sample(0)), TEAL), `cut: it starts on the main camera, got ${JSON.stringify(await page.evaluate(() => globalThis.__src.sample(0)))}`);
  const d0 = await page.evaluate(() => globalThis.__src.debug());
  expect(d0.feeds.length === 3, `cut: every camera in the show is already playing, got ${JSON.stringify(d0.feeds)}`);
  expect(await page.evaluate(() => [...document.querySelectorAll('#box video')].every((v) => v.readyState >= 2 && !v.paused)), 'cut: including the two that are not on air');

  // A plain cut: sampled on every frame the browser draws.
  await record(page);
  await page.waitForTimeout(150);
  await setNote(page, { cut: 'close', seq: 1, cutSeq: 1 });
  await page.waitForTimeout(450);
  let run = await stop(page);
  expect(run.length > 15, `cut: enough frames were looked at (${run.length})`);
  expect(run.every((s) => !dark(s.c)), `cut: no frame is black, got ${JSON.stringify(run.filter((s) => dark(s.c)).slice(0, 3).map((s) => s.c))}`);
  expect(run.every((s) => near(s.c, TEAL) || near(s.c, RED)), `cut: every frame is one camera or the other, never a mix, got ${JSON.stringify(run.filter((s) => !near(s.c, TEAL) && !near(s.c, RED)).slice(0, 3).map((s) => s.c))}`);
  expect(near(run.at(-1).c, RED), 'cut: and it ends on the close camera');
  { const firstRed = run.findIndex((s) => near(s.c, RED)); expect(firstRed > 0 && run.slice(firstRed).every((s) => near(s.c, RED)), 'cut: once it has cut it does not flick back'); }
  expect((await page.evaluate(() => globalThis.__src.debug())).cuts === 1, 'cut: one cut was made');

  // Ten cuts in a row, as a controller working the buttons would.
  await record(page);
  for (let k = 0; k < 10; k += 1) { await setNote(page, { cut: k % 2 ? 'close' : 'main', seq: 2 + k, cutSeq: 2 + k }); await page.waitForTimeout(90); }
  await page.waitForTimeout(200);
  run = await stop(page);
  expect(run.every((s) => !dark(s.c)), `ten cuts: no frame is black in ${run.length} frames`);
  expect(near(run.at(-1).c, RED), 'ten cuts: and it is on the last camera asked for');

  // A camera that has only just joined and has no picture yet.
  await page.evaluate(() => { const p = globalThis.__person('camfeed-a-side-9', { lateMs: 700 }); const r = globalThis.__world.rooms.at(-1); r.remoteParticipants.delete('camfeed-a-side-3'); r.remoteParticipants.set(p.identity, p); r.emit('trackSubscribed', p.videoTrackPublications.values().next().value.track, null, p); });
  await page.waitForTimeout(100);
  await record(page);
  await setNote(page, { cut: 'side', seq: 20, cutSeq: 20 });
  await page.waitForTimeout(350);
  let mid = await page.evaluate(() => globalThis.__src.debug());
  expect(mid.layers[0].shown === 'camfeed-a-close-2' && mid.layers[0].waitingFor === 'camfeed-a-side-9', `late camera: the camera on air stays on air until the new one has a picture, got ${JSON.stringify(mid.layers[0])}`);
  await page.waitForTimeout(900);
  run = await stop(page);
  expect(run.every((s) => !dark(s.c)), `late camera: no frame is black while waiting, got ${JSON.stringify(run.filter((s) => dark(s.c)).slice(0, 3).map((s) => s.c))}`);
  expect((await page.evaluate(() => globalThis.__src.debug())).layers[0].shown === 'camfeed-a-side-9', 'late camera: and it goes on air when its picture arrives');
  expect(near(run.at(-1).c, [106, 76, 147]), `late camera: showing its own picture, got ${JSON.stringify(run.at(-1).c)}`);

  // A look on one camera.
  await setNote(page, { cut: 'close', seq: 30, cutSeq: 30, looks: { close: { lut: 'mono', strength: 1 } } });
  await page.waitForTimeout(400);
  let d = await page.evaluate(() => globalThis.__src.debug());
  expect(d.gl, 'look: this browser can draw looks');
  let c = await page.evaluate(() => globalThis.__src.sample(0));
  expect(d.layers[0].graded && c && Math.abs(c[0] - c[1]) < 10 && Math.abs(c[1] - c[2]) < 10, `look: the close camera is black and white, got ${JSON.stringify(c)}`);
  await page.screenshot({ path: path.join(OUT, '4-look-mono.png') });
  // Cut to a camera with no look of its own: it is in colour.
  await record(page);
  await setNote(page, { cut: 'main', seq: 31, cutSeq: 31, looks: { close: { lut: 'mono', strength: 1 } } });
  await page.waitForTimeout(350);
  run = await stop(page);
  expect(run.every((s) => !dark(s.c)), 'look: cutting from a graded camera to a plain one has no black frame');
  expect(near(run.at(-1).c, TEAL) && !run.at(-1).d.layers[0].graded, `look: the main camera is as it is, got ${JSON.stringify(run.at(-1).c)}`);
  // The same look at half strength is between the two.
  await setNote(page, { cut: 'close', seq: 32, cutSeq: 32, looks: { close: { lut: 'mono', strength: 0.5 } } });
  await page.waitForTimeout(350);
  c = await page.evaluate(() => globalThis.__src.sample(0));
  expect(c && c[0] > c[1] + 20 && c[0] < 225, `look: at half strength it is part way, got ${JSON.stringify(c)}`);
  // A look for the whole show reaches a camera with none of its own.
  await setNote(page, { cut: 'main', seq: 33, cutSeq: 33, look: { lut: 'mono', strength: 1 } });
  await page.waitForTimeout(350);
  c = await page.evaluate(() => globalThis.__src.sample(0));
  expect(c && Math.abs(c[0] - c[1]) < 10 && Math.abs(c[1] - c[2]) < 10, `look: a look for every camera is on the main camera, got ${JSON.stringify(c)}`);
  // And it comes off again.
  await setNote(page, { cut: 'main', seq: 34, cutSeq: 34 });
  await page.waitForTimeout(300);
  expect(near(await page.evaluate(() => globalThis.__src.sample(0)), TEAL), 'look: taking the look off shows the camera as it is');

  // A crossfade.
  await setNote(page, { cut: 'main', seq: 40, cutSeq: 40, transition: { type: 'fade', durationMs: 600 } });
  await page.waitForTimeout(200);
  await record(page);
  await page.waitForTimeout(100);
  await setNote(page, { cut: 'close', seq: 41, cutSeq: 41, transition: { type: 'fade', durationMs: 600 } });
  await page.waitForTimeout(1000);
  run = await stop(page);
  const mixes = run.filter((s) => !near(s.c, TEAL, 20) && !near(s.c, RED, 20));
  expect(run.every((s) => !dark(s.c)), `fade: no frame is black, got ${JSON.stringify(run.filter((s) => dark(s.c)).slice(0, 3).map((s) => s.c))}`);
  expect(mixes.length >= 5, `fade: there are frames part way between the two cameras (${mixes.length} of ${run.length})`);
  expect(mixes.every((s) => s.c[0] > 40 && s.c[0] < 235), `fade: and they are mixes of the two, got ${JSON.stringify(mixes.slice(0, 3).map((s) => s.c))}`);
  expect(near(run[0].c, TEAL) && near(run.at(-1).c, RED), 'fade: from the main camera to the close camera');
  { const span = mixes.length ? mixes.at(-1).t - mixes[0].t : 0; expect(span > 300 && span < 800, `fade: it lasts about as long as it was asked to (${Math.round(span)} ms of 600)`); }
  expect((await page.evaluate(() => globalThis.__src.debug())).fx === null, 'fade: and it gets out of the way when it is done');
  // Back to plain cuts.
  await setNote(page, { cut: 'close', seq: 42, cutSeq: 41 });
  await record(page);
  await setNote(page, { cut: 'main', seq: 43, cutSeq: 42 });
  await page.waitForTimeout(300);
  run = await stop(page);
  expect(run.every((s) => near(s.c, TEAL) || near(s.c, RED)), 'fade off: a cut is a cut again');

  // Every other transition runs, ends, and never shows an empty frame.
  for (const type of ['flash', 'dip', 'swipe', 'whip', 'punch', 'filmroll', 'glitch', 'lightleak']) {
    const to = (await page.evaluate(() => globalThis.__src.debug())).layers[0].shown.includes('close') ? 'main' : 'close';
    await setNote(page, { cut: to === 'main' ? 'close' : 'main', seq: 50, cutSeq: 50, transition: { type, durationMs: 300 } });
    await page.waitForTimeout(120);
    await record(page);
    await setNote(page, { cut: to, seq: 51, cutSeq: 51, transition: { type, durationMs: 300 } });
    await page.waitForTimeout(150);
    const during = await page.evaluate(() => globalThis.__src.debug());
    await page.waitForTimeout(450);
    run = await stop(page);
    expect(during.fx?.type === type, `${type}: it runs, got ${JSON.stringify(during.fx)}`);
    expect(run.every((s) => s.c !== null), `${type}: there is always a picture`);
    expect(near(run.at(-1).c, to === 'close' ? RED : TEAL) && run.at(-1).d.fx === null, `${type}: it ends on the camera asked for and gets out of the way, got ${JSON.stringify(run.at(-1).c)}`);
  }
  await page.close();
}


// ── Versus, and a landscape show ──────────────────────────────
{
  const page = await newPage({ layout: 'versus', people: [['contestant-a-1', { mic: true }], ['contestant-b-2', { mic: true }]], metadata: JSON.stringify({ cut: 'main', versusView: 'conversation' }) });
  await page.waitForTimeout(1200);
  let v = await shown(page);
  expect(v.length === 2 && v[0].camera === 'contestant-a-1' && v[1].camera === 'contestant-b-2' && v[0].height === '50%' && v[1].top === '50%', `versus: both artists, one above the other, got ${JSON.stringify(v)}`);
  expect((await sounds(page)).length === 2, 'versus: and both are heard');
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); r.metadata = JSON.stringify({ cut: 'main', versusView: 'b_performing' }); r.emit('roomMetadataChanged'); });
  await page.waitForTimeout(300);
  v = await shown(page);
  expect(v.length === 2 && v[0].camera === 'contestant-b-2' && v[0].width === '100%' && v[1].camera === 'contestant-a-1' && v[1].z === '1', `versus: B full, A in the corner, got ${JSON.stringify(v)}`);
  await page.screenshot({ path: path.join(OUT, 'program-3-versus.png') });
  await page.close();
}
{
  const page = await newPage({ layout: 'versus', people: [['contestant-a-1', { mic: true }], ['contestant-b-2', { mic: true }]], metadata: JSON.stringify({ cut: 'main', versusView: 'conversation' }) }, { width: 640, height: 360 });
  await page.waitForTimeout(1200);
  const v = await shown(page);
  expect(v.length === 2 && v[0].width === '50%' && v[1].left === '50%', `landscape: a show booked landscape is composed side by side, got ${JSON.stringify(v)}`);
  await page.close();
}

await browser.close(); server.close();
console.log(problems.length ? problems.join('\n') : 'ALL GOOD');
console.log(`${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
