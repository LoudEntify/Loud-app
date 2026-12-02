// Walks the website's controller in a real browser. The pretend server
// keeps the programme with the real rules (lib/program.js), so a change
// asked for here is answered as the real route would answer it.
//
//   cd scripts/screen-harness && PLAYWRIGHT_PATH=... node liveroom/control-run.mjs
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { applyProgramChange, normaliseProgram, programNote } from '../../../lib/program.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const H = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(H, '../../..');
const OUT = path.join(H, '../out/liveroom'); fs.mkdirSync(OUT, { recursive: true });

const stub = (code) => ({ contents: code, loader: 'js', resolveDir: H });
const rootRequire = createRequire(path.join(REPO, 'package.json'));
await build({
  entryPoints: [path.join(H, 'control-page.jsx')], bundle: true, format: 'iife', outfile: path.join(OUT, 'control.bundle.js'), logLevel: 'warning',
  jsx: 'automatic', loader: { '.js': 'jsx' }, define: { 'process.env.NODE_ENV': '"development"' }, nodePaths: [path.join(REPO, 'node_modules')],
  plugins: [{ name: 'stand-ins', setup(b) {
    b.onResolve({ filter: /^livekit-client$/ }, () => ({ path: path.join(H, 'fake-livekit.js') }));
    // One React: the website's own, for this file and for the component alike.
    b.onResolve({ filter: /^(react|react-dom)(\/.*)?$/ }, (a) => ({ path: rootRequire.resolve(a.path) }));
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'next-navigation', namespace: 'stub' }));
    b.onResolve({ filter: /lib\/useSession$/ }, () => ({ path: 'use-session', namespace: 'stub' }));
    b.onLoad({ filter: /^next-navigation$/, namespace: 'stub' }, () => stub('export const useRouter = () => ({ replace() {}, push() {} });'));
    b.onLoad({ filter: /^use-session$/, namespace: 'stub' }, () => stub('const S = { session: { user: { id: "u1" } }, loading: false, accessToken: "tok" }; export const useSession = () => S;'));
  } }],
});

// ── the pretend server ──
const state = { program: null, look: null, calls: [] };
const html = '<!doctype html><meta charset="utf-8"><style>:root{--porcelain:#fdfffc;--ink:#011627;--teal:#2ec4b6;--red:#e71d36;--orange:#ff9f1c}body{margin:0;background:#0a1f2e;font-family:sans-serif}button{border:0;cursor:pointer;font:inherit}.v-ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}</style><body><div id="root"></div><script src="/control.bundle.js"></script>';
const readBody = (req) => new Promise((res) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => { try { res(JSON.parse(d || '{}')); } catch { res({}); } }); });
const server = http.createServer(async (req, res) => {
  const json = (body, status = 200) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  const url = req.url.split('?')[0];
  if (url === '/api/token') return json({ token: 't', url: 'wss://pretend' });
  if (url === '/control.bundle.js') { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(path.join(OUT, 'control.bundle.js'))); }
  if (/\/console$/.test(url)) return json({ show: { id: 'show-1', title: 'Friday live', room_name: 'show-abc', performance_mode: 'solo', actual_started_at: new Date(Date.now() - 60000).toISOString(), actual_ended_at: null, look: state.look }, slot: 'a', program: normaliseProgram(state.program) });
  if (/\/tick$/.test(url)) return json({ live: true, program: normaliseProgram(state.program) });
  if (/\/program$/.test(url) && req.method === 'POST') {
    const body = await readBody(req); state.calls.push(body);
    if (state.fail) return json({ error: 'We could not make that change. Try again.' }, 503);
    const r = applyProgramChange(state.program, { take: body.take, mode: body.mode, look: body.look, transition: body.transition }, { by: body.by });
    if (r.refused) return json({ error: r.refused }, 400);
    state.program = r.program; if (r.showLook) state.look = r.showLook;
    return json({ ok: true, program: r.program, look: state.look, note: programNote(r.program, { showLook: state.look }) });
  }
  if (url === '/api/camfeed/pair') { const body = await readBody(req); state.calls.push(body); return json({ pairing: { code: 'ABC2K9', role: body.role, expiresAt: new Date(Date.now() + 600000).toISOString() } }); }
  if (url.startsWith('/api/')) return json({});
  res.setHeader('content-type', 'text/html'); return res.end(html);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

const problems = [];
const expect = (ok, msg) => { if (!ok) problems.push(`EXPECT FAILED: ${msg}`); };
const browser = await chromium.launch();
const t = (page, id) => page.locator(`[data-testid="${id}"]`);
const PEOPLE = [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', {}]];

for (const [w, h, name] of [[1280, 800, 'laptop'], [390, 844, 'phone']]) {
  state.program = null; state.look = null; state.calls = []; state.fail = false;
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => problems.push(`pageerror (${name}): ${String(e).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console (${name}): ${m.text().slice(0, 300)}`); });
  await page.goto(`${base}#${encodeURIComponent(JSON.stringify({ people: PEOPLE }))}`);
  await page.waitForTimeout(1500);
  if (!(await t(page, 'control-screen').count())) { problems.push(`${name}: the controller did not render. On the page: "${(await page.locator('body').innerText()).slice(0, 200)}"`); await page.close(); continue; }
  const attr = (id, a) => t(page, id).getAttribute(a);
  const program = () => state.calls.filter((c) => !c.action);

  expect(await attr('control-screen', 'data-wide') === (name === 'laptop' ? '1' : '0'), `${name}: the ${name === 'laptop' ? 'advanced' : 'phone'} layout is used`);
  // The three things on one page.
  expect(await attr('control-program', 'data-showing') === 'contestant-a-1', `${name}: VIEWERS SEE shows the main camera, got ${await attr('control-program', 'data-showing')}`);
  expect((await t(page, 'control-on-air').innerText()).includes('MAIN'), `${name}: and says so`);
  expect(await t(page, 'feed-main').count() === 1 && await t(page, 'feed-close').count() === 1, `${name}: both cameras are in the list`);
  expect(await page.evaluate(() => [...document.querySelectorAll('[data-testid="control-feeds"] video')].every((v) => v.readyState >= 2 && v.videoWidth > 0)), `${name}: and each is a live picture`);
  expect(await attr('control-preview', 'data-showing') === 'contestant-a-1', `${name}: the preview starts on the camera on air`);
  for (const id of ['control-program', 'control-preview', 'control-take']) { const r = await t(page, id).boundingBox(); expect(r && r.x >= 0 && r.x + r.width <= w + 0.5 && r.y >= 0 && r.y + r.height <= h + 0.5, `${name}: ${id} is on the first screen, got ${JSON.stringify(r)}`); }
  await page.screenshot({ path: path.join(OUT, `control-1-${name}.png`) });

  // Pick the close camera and try a look on it. Nothing is on air yet.
  await t(page, 'feed-close').click(); await page.waitForTimeout(250);
  expect(await attr('control-preview', 'data-showing') === 'camfeed-a-close-2' && await attr('control-program', 'data-showing') === 'contestant-a-1', `${name}: a picked camera goes to the preview and not on air`);
  await t(page, 'control-look-mono').click(); await page.waitForTimeout(450);
  expect(await attr('control-preview', 'data-look') === 'mono' && await attr('control-program', 'data-look') === 'none' && program().length === 0, `${name}: the look being tried is only in the preview`);
  // The preview really is black and white: read the colour on screen.
  const grey = await page.evaluate(() => { const c = document.querySelector('[data-testid="control-preview"] canvas'); if (!c || !c.width) return null; const x = document.createElement('canvas'); x.width = 2; x.height = 2; const g = x.getContext('2d'); g.drawImage(c, c.width * 0.3, c.height * 0.2, c.width * 0.4, c.height * 0.1, 0, 0, 2, 2); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); });
  expect(grey && Math.abs(grey[0] - grey[1]) < 10 && Math.abs(grey[1] - grey[2]) < 10, `${name}: the preview is drawn in black and white, got ${JSON.stringify(grey)}`);
  expect((await t(page, 'control-preview-line').innerText()).includes('not on air yet'), `${name}: and the page says it is not on air yet`);
  await page.screenshot({ path: path.join(OUT, `control-2-${name}.png`) });
  // Use this look: published without cutting.
  await t(page, 'control-use-look').click(); await page.waitForTimeout(300);
  expect(program().length === 1 && program()[0].look?.camera === 'close' && program()[0].look?.lut === 'mono' && program()[0].take === undefined && program()[0].by === 'controller', `${name}: Use this look publishes it and does not cut, got ${JSON.stringify(program())}`);
  // Take.
  await t(page, 'control-take').click(); await page.waitForTimeout(350);
  expect(program().at(-1).take === 'close', `${name}: Take asks for the previewed camera, got ${JSON.stringify(program().at(-1))}`);
  expect(await attr('control-program', 'data-showing') === 'camfeed-a-close-2' && await attr('control-program', 'data-look') === 'mono', `${name}: and VIEWERS SEE is that camera with its look`);
  expect((await t(page, 'control-director').innerText()).includes('Manual'), `${name}: a take by hand is Manual`);
  // Double-click a camera: taken straight away.
  await t(page, 'feed-main').dblclick(); await page.waitForTimeout(350);
  expect(program().at(-1).take === 'main' && await attr('control-program', 'data-showing') === 'contestant-a-1', `${name}: a double-click takes a camera straight away`);
  // A transition.
  await t(page, 'control-transition-fade').click(); await page.waitForTimeout(250);
  expect(program().at(-1).transition?.type === 'fade', `${name}: a transition is chosen, got ${JSON.stringify(program().at(-1))}`);
  if (name === 'laptop') {
    expect(await t(page, 'control-transition-length').count() === 1, 'laptop: its length can be set');
    // The keyboard.
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('2'); await page.waitForTimeout(150);
    expect(await attr('control-preview', 'data-showing') === 'camfeed-a-close-2', 'laptop: 2 picks the second camera');
    await page.keyboard.press('Enter'); await page.waitForTimeout(700);
    expect(program().at(-1).take === 'close' && await attr('control-program', 'data-showing') === 'camfeed-a-close-2', 'laptop: Enter takes it');
    await page.keyboard.press('a'); await page.waitForTimeout(250);
    expect(program().at(-1).mode === 'auto' && (await t(page, 'control-director').innerText()).includes('Auto'), 'laptop: A hands back to Auto');
  } else {
    expect(await t(page, 'control-transition-length').count() === 0, 'phone: the length slider is the laptop\'s');
  }
  // A cut made somewhere else (the artist's phone) shows here.
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); r.metadata = JSON.stringify({ cut: 'main', mode: 'manual', seq: 99, cutSeq: 99, at: Date.now() }); r.emit('roomMetadataChanged'); });
  await page.waitForTimeout(700);
  expect(await attr('control-program', 'data-showing') === 'contestant-a-1', `${name}: a cut made on the artist's phone shows here`);
  // The server says no.
  state.fail = true;
  await t(page, 'feed-close').click(); await page.waitForTimeout(150);
  await t(page, 'control-take').click(); await page.waitForTimeout(400);
  expect(await attr('control-program', 'data-showing') === 'contestant-a-1' && await t(page, 'control-said').count() === 1, `${name}: a change the server refused is put back and said`);
  state.fail = false;
  // Add a camera.
  await t(page, 'control-add-camera').scrollIntoViewIfNeeded(); await t(page, 'control-add-camera').click(); await page.waitForTimeout(500);
  const invite = state.calls.find((c) => c.action === 'invite');
  expect(invite && invite.role === 'side' && invite.context === 'show' && invite.show_id === 'show-1' && invite.room === 'show-abc', `${name}: Add a camera asks for the next free camera, in this show, got ${JSON.stringify(invite)}`);
  expect((await t(page, 'control-add-code').innerText()).trim() === 'ABC2K9', `${name}: the code is shown`);
  expect((await attr('control-add-this-computer', 'href')).endsWith('/cam/pair?code=ABC2K9'), `${name}: and this computer's own camera can be the one`);
  expect(await page.locator('[data-testid="control-add-panel"] img').count() === 1, `${name}: with a code to scan`);
  await page.screenshot({ path: path.join(OUT, `control-3-${name}.png`), fullPage: true });
  await page.close();
}

await browser.close(); server.close();
console.log(problems.length ? problems.join('\n') : 'ALL GOOD');
console.log(`${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
