// Walks the studio board in a real browser, on a laptop and at a phone's
// width. The pretend server keeps the programme with the real rules
// (lib/program.js), so a change asked for here is answered as the real
// route would answer it.
//
//   cd scripts/screen-harness && PLAYWRIGHT_PATH=... node liveroom/studio-run.mjs
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { applyProgramChange, normaliseProgram, programNote } from '../../../lib/program.js';
import { techniqueChange } from '../../../lib/techniques.js';
import { DEFAULT_DIRECTION, normaliseDirection } from '../../../lib/direction.js';
import { mergeRemote } from '../../../lib/cameraRemote.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const H = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(H, '../../..');
const OUT = path.join(H, '../out/liveroom'); fs.mkdirSync(OUT, { recursive: true });

const stub = (code) => ({ contents: code, loader: 'jsx', resolveDir: H });
const rootRequire = createRequire(path.join(REPO, 'package.json'));
await build({
  entryPoints: [path.join(H, 'studio-page.jsx')], bundle: true, format: 'iife', outfile: path.join(OUT, 'studio.bundle.js'), logLevel: 'warning',
  jsx: 'automatic', loader: { '.js': 'jsx' }, define: { 'process.env.NODE_ENV': '"development"' }, nodePaths: [path.join(REPO, 'node_modules')],
  plugins: [{ name: 'stand-ins', setup(b) {
    b.onResolve({ filter: /^livekit-client$/ }, () => ({ path: path.join(H, 'fake-livekit.js') }));
    b.onResolve({ filter: /^(react|react-dom)(\/.*)?$/ }, (a) => ({ path: rootRequire.resolve(a.path) }));
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'next-navigation', namespace: 'stub' }));
    b.onResolve({ filter: /lib\/useSession$/ }, () => ({ path: 'use-session', namespace: 'stub' }));
    b.onResolve({ filter: /lib\/artistPublish$/ }, () => ({ path: 'artist-publish', namespace: 'stub' }));
    b.onResolve({ filter: /lib\/telemetry$/ }, () => ({ path: 'telemetry', namespace: 'stub' }));
    b.onResolve({ filter: /\/AudioDeckPanel$/ }, () => ({ path: 'audio-deck', namespace: 'stub' }));
    b.onLoad({ filter: /^next-navigation$/, namespace: 'stub' }, () => stub('export const useRouter = () => ({ replace(p) { globalThis.__went = p; }, push(p) { globalThis.__went = p; } });'));
    b.onLoad({ filter: /^use-session$/, namespace: 'stub' }, () => stub('const S = { session: { user: { id: "u1", email: "ama@example.test" } }, loading: false, accessToken: "tok" }; export const useSession = () => S;'));
    b.onLoad({ filter: /^artist-publish$/, namespace: 'stub' }, () => stub('const noop = () => {}; export const useArtistPublish = () => ({ phase: globalThis.__publish.phase, elsewhere: globalThis.__publish.elsewhere, error: null, nodes: globalThis.__publish.elsewhere ? null : { pretend: true }, audioContext: null, room: null, start: noop, stop: noop, retry: noop, takeOver: () => { globalThis.__tookOver = true; } });'));
    b.onLoad({ filter: /^telemetry$/, namespace: 'stub' }, () => stub('export const track = () => {};'));
    b.onLoad({ filter: /^audio-deck$/, namespace: 'stub' }, () => stub('import { useEffect } from "react"; export default function Deck({ showPhase, onCueSheetChange, onBackingPlayerChange, onSyncDelayChange }) { useEffect(() => { globalThis.__track = globalThis.__track || { at: 0, playing: false }; onBackingPlayerChange && onBackingPlayerChange({ getElapsed: () => globalThis.__track.at, isPlaying: () => globalThis.__track.playing }); onSyncDelayChange && onSyncDelayChange(0); globalThis.__setSheet = onCueSheetChange || null; }, []); return <div data-testid="pretend-desk" data-phase={showPhase}>The sound desk</div>; }'));
  } }],
});

// ── the pretend server ──
const state = { program: null, look: null, calls: [], fail: false, live: true, ended: false, direction: normaliseDirection(DEFAULT_DIRECTION), prompt: null, pairings: [] };
const css = fs.readFileSync(path.join(REPO, 'app/viewer.css'), 'utf8');
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--porcelain:#fdfffc;--ink:#011627;--teal:#2ec4b6;--red:#e71d36;--orange:#ff9f1c;--touch:44px}*,*::before,*::after{box-sizing:border-box}body{margin:0;background:#080d13}button{border:0;cursor:pointer;font:inherit}</style><link rel="stylesheet" href="/viewer.css"><div id="root"></div><script src="/studio.bundle.js"></script>`;
const readBody = (req) => new Promise((res) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => { try { res(JSON.parse(d || '{}')); } catch { res({}); } }); });
const showRow = () => ({ id: 'show-1', title: 'Friday live', room_name: 'show-abc', performance_mode: state.versus ? 'versus' : 'solo', versus_view: state.view, artist: { display_name: 'Kofi' }, artist_b: { display_name: 'Nia' }, orientation: 'portrait', slated_at: new Date(Date.now() + (state.live ? -60000 : 10 * 60000)).toISOString(), actual_started_at: state.live ? new Date(Date.now() - 60000).toISOString() : null, actual_ended_at: null, delivery_state: 'ok', look: state.look });
const server = http.createServer(async (req, res) => {
  const json = (body, status = 200) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  const url = req.url.split('?')[0];
  if (url === '/api/token') return json({ token: 't', url: 'wss://pretend' });
  if (url === '/studio.bundle.js') { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(path.join(OUT, 'studio.bundle.js'))); }
  if (url === '/viewer.css') { res.setHeader('content-type', 'text/css'); return res.end(css); }
  if (/\/console$/.test(url)) return json({ show: showRow(), slot: 'a', program: normaliseProgram(state.program), lastKitCheck: [{ item: 'camera_frames' }] });
  if (/\/tick$/.test(url)) return json({ live: state.live, program: normaliseProgram(state.program), viewers: 12, delivery: { state: 'ok' }, prompt: state.prompt, versusView: state.view, pendingRequest: state.request, director: state.director });
  if (/\/versus$/.test(url)) { const body = await readBody(req); state.calls.push({ versus: body.action }); if (body.action === 'conversation') state.view = 'conversation'; else state.view = 'a_performing'; return json({ view: state.view }); }
  if (/\/stage-request$/.test(url)) { const body = await readBody(req); state.calls.push({ answer: body.answer }); state.request = null; if (body.answer === 'handover') state.view = 'b_performing'; return json({ view: state.view }); }
  if (/\/go-live$/.test(url)) { state.calls.push({ goLive: true }); state.live = true; return json({ ok: true }); }
  if (/\/end$/.test(url)) { state.calls.push({ end: true }); state.ended = true; return json({ ok: true }); }
  if (/\/decisions$/.test(url) && req.method === 'POST') { const body = await readBody(req); state.calls.push({ thumbs: body }); return json({ ok: true, decision_id: 'd-1', verdict: body.verdict, reason: body.reason || null }); }
  if (/\/program$/.test(url) && req.method === 'POST') {
    const body = await readBody(req); state.calls.push(body);
    if (state.fail) return json({ error: 'We could not make that change. Try again.' }, 503);
    const r = applyProgramChange(state.program, { take: body.take, mode: body.mode, look: body.look, transition: body.transition, perform: body.perform, direction: body.direction }, { by: body.by });
    if (r.refused) return json({ error: r.refused }, 400);
    state.program = r.program; if (r.showLook) state.look = r.showLook;
    return json({ ok: true, program: r.program, look: state.look, note: programNote(r.program, { showLook: state.look }) });
  }
  if (url === '/api/artist/direction') {
    if (req.method === 'PUT') { const body = await readBody(req); state.direction = normaliseDirection(body.settings); state.calls.push({ direction: state.direction }); }
    return json({ settings: state.direction });
  }
  if (url === '/api/camfeed/pair') {
    const body = await readBody(req);
    if (body.action === 'list') return json({ pairings: state.pairings });
    state.calls.push(body);
    if (body.action === 'control') {
      // By camera, for a cue: found by what it is, and the technique made for its lens (as the real route does).
      const row = body.id ? state.pairings.find((x) => x.id === body.id) : state.pairings.find((x) => x.role === (body.role === 'main' ? 'wide' : body.role));
      if (!row) return json({ error: 'That camera is not paired.' }, 404);
      if (body.technique) { const made = techniqueChange(body.technique, { limits: row.device.limits, zoom: row.device.zoom }); if (!made.change) return json({ ok: true, skipped: made.why }); body.change = made.change; }
      const merged = mergeRemote(row.remote, body.change);
      if (!merged.changed) return json({ error: 'That is not a camera setting.' }, 400);
      row.remote = merged.remote;
      return json({ ok: true, remote: merged.remote });
    }
    if (body.action === 'revoke') { if (!body.unused) state.pairings = state.pairings.filter((p) => p.id !== body.id); return json({ ok: true }); }
    return json({ pairing: { id: `code-${body.role}`, code: 'ABC2K9', role: body.role, expiresAt: new Date(Date.now() + 600000).toISOString() } });
  }
  if (url === '/api/viewer/comments') return json({ comments: state.live ? [{ id: 1, author: 'kofi', body: 'Sounding good tonight' }] : [] });
  if (url === '/api/show-prompts') { const body = await readBody(req); state.calls.push({ prompt: body, method: req.method }); state.prompt = req.method === 'POST' ? { id: 'p1', body: body.body } : null; return json({ ok: true }); }
  if (url.startsWith('/api/')) return json({});
  res.setHeader('content-type', 'text/html'); return res.end(html);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

const problems = [];
const expect = (ok, msg) => { if (!ok) problems.push(`EXPECT FAILED: ${msg}`); };
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const t = (page, id) => page.locator(`[data-testid="${id}"]`);
const PEOPLE = [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', {}]];
const PAIRED = () => [{ id: 'pair-1', code: 'KX49PD', role: 'close', context: 'show', expiresAt: new Date(Date.now() + 600000).toISOString(), pairedAt: new Date(Date.now() - 600000).toISOString(), lastSeenAt: new Date().toISOString(), live: true, remote: null, device: { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 }, seq: 0, v: 2, fps: 30, rates: [30, 60] } }];
const reset = (over = {}) => Object.assign(state, { versus: false, view: 'conversation', request: null, director: null, program: null, look: null, calls: [], fail: false, live: true, ended: false, direction: normaliseDirection(DEFAULT_DIRECTION), prompt: null, pairings: PAIRED() }, over);
const open = async (w, h, name, hash) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, permissions: ['camera'] });
  page.on('pageerror', (e) => problems.push(`pageerror (${name}): ${String(e).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console (${name}): ${m.text().slice(0, 300)}`); });
  await page.goto(`${base}#${encodeURIComponent(JSON.stringify(hash))}`);
  await page.waitForTimeout(1600);
  return page;
};

for (const [w, h, name] of [[1366, 800, 'laptop'], [390, 844, 'phone']]) {
  reset();
  const page = await open(w, h, name, { people: PEOPLE });
  if (!(await t(page, 'studio-board').count())) { problems.push(`${name}: the board did not render. On the page: "${(await page.locator('body').innerText()).slice(0, 200)}"`); await page.close(); continue; }
  const attr = (id, a) => t(page, id).getAttribute(a);
  const program = () => state.calls.filter((c) => c.by);

  // One dashboard, in sections, in the order a controller looks.
  expect(await attr('studio-board', 'data-layout') === (name === 'laptop' ? 'wide' : 'stacked'), `${name}: the ${name === 'laptop' ? 'two-column' : 'one-column'} layout`);
  const order = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="board-"][id^="board-"]')].map((e) => e.id.replace('board-', '')));
  for (const key of ['picture', 'direction', 'colour', 'sound', 'prompts', 'devices', 'audience']) expect(order.includes(key), `${name}: the ${key} section is on the board, got ${order.join(',')}`);
  expect(order[0] === 'picture', `${name}: the picture is first, got ${order.join(',')}`);
  expect(await attr('studio-board', 'data-part') === 'performer' && (await t(page, 'board-part').innerText()).includes('is the controller'), `${name}: this computer performs and controls, and says so`);
  expect((await t(page, 'board-live').innerText()).startsWith('LIVE'), `${name}: the show is live with a clock`);
  expect((await t(page, 'delivery-state').innerText()) === 'DELIVERING', `${name}: delivery is reported`);
  expect((await t(page, 'board-viewers').innerText()).includes('12'), `${name}: the viewer count`);
  expect((await t(page, 'board-comments').innerText()).includes('Sounding good tonight'), `${name}: what viewers say`);
  const wideOnes = await page.evaluate(() => (document.documentElement.scrollWidth <= window.innerWidth + 1 ? [] : [...document.querySelectorAll('.v-board *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest('.v-board-feeds') && !e.closest('.v-board-jump')).slice(0, 4).map((e) => `${e.tagName}.${String(e.className).slice(0, 30)}:${Math.round(e.getBoundingClientRect().right)}`)));
  expect(wideOnes.length === 0, `${name}: nothing scrolls sideways, got ${wideOnes.join(' | ')}`);

  // Picture.
  expect(await attr('board-program', 'data-showing') === 'contestant-a-1' && (await t(page, 'board-on-air').innerText()).includes('MAIN'), `${name}: VIEWERS SEE shows the main camera`);
  expect(await t(page, 'board-feed-main').count() === 1 && await t(page, 'board-feed-close').count() === 1, `${name}: both cameras are listed`);
  expect(await page.evaluate(() => [...document.querySelectorAll('[data-testid="board-feeds"] video')].every((v) => v.readyState >= 2 && v.videoWidth > 0)), `${name}: and each is a live picture`);
  if (name === 'laptop') for (const id of ['board-program', 'board-preview', 'board-take', 'board-auto']) { const r = await t(page, id).boundingBox(); expect(r && r.y >= 0 && r.y + r.height <= h + 0.5, `laptop: ${id} is on the first screen, got ${JSON.stringify(r)}`); }
  await page.screenshot({ path: path.join(OUT, `studio-1-${name}.png`), fullPage: name === 'phone' });

  // Perform (20 Dec): a song inside the show. Until it is pressed nobody is asked to cut and nothing is judged.
  const perfNow = () => normaliseProgram(state.program).perf;
  expect(await attr('board-perform', 'data-on') === 'no' && (await t(page, 'board-perform-line').innerText()).startsWith('Tap Perform when a song starts'), `${name}: before a performance the board says to tap Perform`);
  expect(await t(page, 'board-auto').isDisabled() && await t(page, 'board-manual').isDisabled() && (await t(page, 'board-director-line').innerText()).startsWith('Tap Perform'), `${name}: Auto and Manual wait for a performance`);
  expect(await t(page, 'board-thumbs').count() === 0, `${name}: no thumbs while talking: a cut is only judged where it is recorded`);
  { const r = await t(page, 'board-perform-go').boundingBox(); expect(r && r.height >= 44 && r.x >= 0 && r.x + r.width <= w + 0.5, `${name}: Perform is big enough to press and on screen, got ${JSON.stringify(r)}`); }
  await t(page, 'board-perform-go').click(); await page.waitForTimeout(250);
  expect(await t(page, 'board-perform-cue').isDisabled() && (await t(page, 'board-perform-cue').innerText()).includes('Load a track with saved cuts first'), `${name}: saved cuts cannot be chosen with no track loaded, and it says why`);
  for (const id of ['board-perform-cue', 'board-perform-auto', 'board-perform-manual', 'board-perform-cancel']) { const r = await t(page, id).boundingBox(); expect(r && r.height >= 44 && r.x >= 0 && r.x + r.width <= w + 0.5, `${name}: ${id} is big enough to press and on screen, got ${JSON.stringify(r)}`); }
  await t(page, 'board-perform-cancel').click(); await page.waitForTimeout(200);
  expect(await t(page, 'board-perform-go').count() === 1 && !perfNow().on, `${name}: Not yet starts nothing`);
  await t(page, 'board-perform-go').click(); await page.waitForTimeout(200);
  await t(page, 'board-perform-auto').click(); await page.waitForTimeout(400);
  expect(program().at(-1)?.perform === 'start' && program().at(-1)?.direction === 'auto' && perfNow().on && perfNow().n === 1, `${name}: Perform, then Auto director, starts performance 1 with the director, got ${JSON.stringify(program().at(-1))}`);
  expect(await attr('board-perform', 'data-on') === 'yes' && (await t(page, 'board-perform-status').innerText()).includes('PERFORMANCE 1') && (await t(page, 'board-perform-line').innerText()).startsWith('The director is cutting this performance'), `${name}: the bar says which performance and who is cutting`);
  { const r = await t(page, 'board-perform-end').boundingBox(); expect(r && r.height >= 44 && r.x + r.width <= w + 0.5, `${name}: End performance is big enough to press and on screen, got ${JSON.stringify(r)}`); }
  await page.screenshot({ path: path.join(OUT, `studio-1b-performing-${name}.png`), fullPage: name === 'phone' });

  // Direction: Auto to start; a take by hand is Manual; Auto hands back.
  expect(await attr('board-auto', 'aria-pressed') === 'true', `${name}: the director starts on Auto`);
  await t(page, 'board-feed-close').click(); await page.waitForTimeout(250);
  expect(await attr('board-preview', 'data-showing') === 'camfeed-a-close-2' && await attr('board-program', 'data-showing') === 'contestant-a-1', `${name}: a picked camera goes to the preview and not on air`);
  await t(page, 'board-take').click(); await page.waitForTimeout(400);
  expect(program().at(-1)?.take === 'close' && program().at(-1)?.by === 'controller' && await attr('board-program', 'data-showing') === 'camfeed-a-close-2', `${name}: Take puts the previewed camera on air, got ${JSON.stringify(program().at(-1))}`);
  expect(await attr('board-manual', 'aria-pressed') === 'true' && (await t(page, 'board-director-line').innerText()).includes('You are cutting'), `${name}: a take by hand is Manual, and the board says who is cutting`);
  await t(page, 'board-auto').click(); await page.waitForTimeout(300);
  expect(program().at(-1)?.mode === 'auto' && await attr('board-auto', 'aria-pressed') === 'true', `${name}: Auto hands the cutting back`);
  await t(page, 'board-feed-main').dblclick(); await page.waitForTimeout(400);
  expect(program().at(-1)?.take === 'main' && await attr('board-program', 'data-showing') === 'contestant-a-1', `${name}: a double-click takes a camera straight away`);
  // Pace and moves are the artist's saved direction, changed from the board.
  await t(page, 'board-pace-lively').click(); await t(page, 'board-move-pan').click(); await page.waitForTimeout(900);
  const dir = state.calls.filter((c) => c.direction).at(-1)?.direction;
  expect(dir && dir.pace === 'lively' && dir.techniques.pan === false && dir.techniques.cut === true, `${name}: pace and a switched-off move are saved, got ${JSON.stringify(dir && { pace: dir.pace, pan: dir.techniques.pan })}`);
  await t(page, 'board-transition-fade').click(); await page.waitForTimeout(300);
  expect(program().at(-1)?.transition?.type === 'fade' && await t(page, 'board-transition-length').count() === 1, `${name}: a transition is chosen and its length can be set`);

  // Colour: tried in the preview, then used on one camera or on all.
  await t(page, 'board-feed-close').click(); await page.waitForTimeout(200);
  const before = program().length;
  await t(page, 'board-look-mono').click(); await page.waitForTimeout(450);
  expect(await attr('board-preview', 'data-look') === 'mono' && await attr('board-program', 'data-look') === 'none' && program().length === before, `${name}: a look being tried is only in the preview`);
  await t(page, 'board-use-look').click(); await page.waitForTimeout(350);
  expect(program().at(-1)?.look?.camera === 'close' && program().at(-1)?.look?.lut === 'mono' && program().at(-1)?.take === undefined, `${name}: Use puts the look on that camera without cutting, got ${JSON.stringify(program().at(-1))}`);
  await t(page, 'board-look-warm').click().catch(() => {}); await page.waitForTimeout(200);
  await t(page, 'board-use-look-all').click(); await page.waitForTimeout(350);
  expect(program().at(-1)?.look?.camera === 'all', `${name}: a look can go on every camera, got ${JSON.stringify(program().at(-1))}`);

  // Sound, prompts, devices.
  expect(await t(page, 'pretend-desk').count() === 1 && await attr('pretend-desk', 'data-phase') === 'live', `${name}: the sound desk is on the board, in its live phase`);
  await t(page, 'board-prompt-body').fill('What should I play next?'); await t(page, 'board-prompt-option-0').fill('The new one'); await t(page, 'board-prompt-option-1').fill('An old favourite');
  await t(page, 'board-push-prompt').click(); await page.waitForTimeout(400);
  const pushed = state.calls.find((c) => c.prompt && c.method === 'POST')?.prompt;
  expect(pushed && pushed.room === 'show-abc' && pushed.body === 'What should I play next?' && pushed.options.length === 2, `${name}: a prompt is pushed to the show, got ${JSON.stringify(pushed)}`);
  await page.waitForTimeout(3200);
  expect(await t(page, 'board-open-prompt').count() === 1, `${name}: the open prompt is shown, with a way to close it`);
  expect(await t(page, 'board-device-pair-1').count() === 1 && (await t(page, 'board-device-pair-1').innerText()).includes('Close camera'), `${name}: the paired phone is listed under Devices`);
  // The paired phone's camera, set from the board.
  expect((await t(page, 'remote-zoom-pair-1').innerText()) === '1.0x' && await attr('remote-pair-1', 'data-settled') === 'yes', `${name}: the phone's own zoom is shown`);
  await t(page, 'remote-zoom-in-pair-1').click(); await page.waitForTimeout(350);
  const asked = state.calls.filter((c) => c.action === 'control').at(-1);
  expect(asked && asked.id === 'pair-1' && asked.change.zoom === 1.5, `${name}: Zoom in asks the phone for the next step, got ${JSON.stringify(asked)}`);
  expect((await t(page, 'remote-zoom-pair-1').innerText()) === '1.5x' && (await t(page, 'remote-line-pair-1').innerText()).startsWith('Sent'), `${name}: the board shows what was asked and says it has been sent`);
  // The phone carries it out and says so at its next check-in.
  state.pairings[0].device = { ...state.pairings[0].device, zoom: 1.5, seq: state.pairings[0].remote.seq };
  await page.waitForTimeout(5600);
  expect(await attr('remote-pair-1', 'data-settled') === 'yes' && (await t(page, 'remote-zoom-pair-1').innerText()) === '1.5x', `${name}: once the phone has done it, the board says so`);
  await t(page, 'remote-lens-pair-1').click(); await page.waitForTimeout(300);
  expect(state.calls.filter((c) => c.action === 'control').at(-1)?.change.facing === 'front', `${name}: the lens can be changed to the front camera`);
  await t(page, 'remote-flip-pair-1').click(); await page.waitForTimeout(300);
  expect(state.calls.filter((c) => c.action === 'control').at(-1)?.change.flip === true, `${name}: and mirrored`);
  // 30 or 60 frames a second, from the board (13 Dec).
  await t(page, 'remote-fps-60-pair-1').click(); await page.waitForTimeout(300);
  expect(state.calls.filter((c) => c.action === 'control').at(-1)?.change.fps === 60 && await attr('remote-fps-60-pair-1', 'aria-pressed') === 'true', `${name}: 60 fps is asked of the phone and shown as chosen`);
  state.pairings[0].device = { ...state.pairings[0].device, fps: 60 };
  // Techniques (13 Dec): one section, on the camera that is lined up, every option, and what the camera says.
  state.pairings[0].device = { ...state.pairings[0].device, seq: state.pairings[0].remote.seq, facing: 'back', flip: false };
  await page.waitForTimeout(5600);
  const lastMove = () => state.calls.filter((c) => c.action === 'control').at(-1)?.change.move;
  const settle = async () => { state.pairings[0].device = { ...state.pairings[0].device, seq: state.pairings[0].remote.seq }; await page.waitForTimeout(1500); };
  expect(await t(page, 'board-techniques').count() === 1 && await attr('tech-camera-close', 'aria-pressed') === 'true', `${name}: Techniques is a section, acting on the paired phone`);
  expect(await attr('tech-size-medium', 'aria-pressed') === 'true' && !(await t(page, 'tech-size-extreme').isDisabled()), `${name}: the shot size the camera is at is marked (1.5x is a medium close-up)`);
  await t(page, 'tech-size-close').click(); await page.waitForTimeout(300);
  expect(state.calls.filter((c) => c.action === 'control').at(-1)?.change.zoom === 2, `${name}: Close-up sets the lens to 2x`);
  state.pairings[0].device = { ...state.pairings[0].device, zoom: 2 }; await settle();
  // Zoom: how far and how long.
  await t(page, 'tech-zoom-to-3').click(); await t(page, 'tech-zoom-over-6000').click();
  expect((await t(page, 'tech-line').innerText()) === 'Push in from 2.0x to 3.0x over 6 s.', `${name}: the line says what the press will do, got ${await t(page, 'tech-line').innerText()}`);
  await t(page, 'tech-do').click(); await page.waitForTimeout(300);
  expect(JSON.stringify(lastMove()) === JSON.stringify({ type: 'zoom', to: 3, durationMs: 6000, easing: 'ease-in-out' }), `${name}: a push in to the chosen zoom over the chosen time, got ${JSON.stringify(lastMove())}`);
  expect((await t(page, 'tech-status').innerText()).startsWith('Sent'), `${name}: and says it was sent`);
  await settle();
  // Pan: up and down as well, how far, how long.
  await t(page, 'tech-tab-pan').click(); await t(page, 'tech-pan-up').click(); await t(page, 'tech-pan-size-large').click(); await t(page, 'tech-pan-over-5000').click();
  await t(page, 'tech-do').click(); await page.waitForTimeout(300);
  expect(JSON.stringify(lastMove()) === JSON.stringify({ type: 'pan', direction: 'up', degree: 0.2, durationMs: 5000, prepare: true }), `${name}: a pan up, a lot, over 5 s, got ${JSON.stringify(lastMove())}`);
  // The phone could not do it, and says why: the board repeats it.
  state.pairings[0].device = { ...state.pairings[0].device, seq: state.pairings[0].remote.seq, note: 'Not done: at frame edge: the picture cannot move up any further', noteSeq: state.pairings[0].remote.seq };
  await page.waitForTimeout(1500);
  expect((await t(page, 'tech-status').innerText()).includes('The camera says: Not done: at frame edge'), `${name}: what the camera could not do is said on the board, got ${await t(page, 'tech-status').innerText()}`);
  // Bop: preset, direction, tempo, length.
  await t(page, 'tech-tab-bop').click(); await t(page, 'tech-bop-hard').click(); await t(page, 'tech-bop-way-up-down').click(); await t(page, 'tech-bop-bpm-100').click(); await t(page, 'tech-bop-for-8000').click();
  await t(page, 'tech-do').click(); await page.waitForTimeout(300);
  expect(JSON.stringify(lastMove()) === JSON.stringify({ type: 'bop', direction: 'up-down', bpm: 100, strength: 1.5, durationMs: 8000, prepare: true }), `${name}: a hard bop, up and down, at 100, for 8 s, got ${JSON.stringify(lastMove())}`);
  expect(!(await t(page, 'tech-status').innerText()).includes('camera says'), `${name}: the old note is not worn by the new request`);
  await settle();
  // Dolly: both directions, with the walk said.
  await t(page, 'tech-tab-dolly').click(); await t(page, 'tech-dolly-out').click(); await t(page, 'tech-dolly-over-8000').click();
  expect((await t(page, 'tech-line').innerText()).includes('walks towards the artist'), `${name}: the dolly says what whoever holds the phone does, got ${await t(page, 'tech-line').innerText()}`);
  await t(page, 'tech-do').click(); await page.waitForTimeout(300);
  expect(JSON.stringify(lastMove()) === JSON.stringify({ type: 'dolly', direction: 'out', durationMs: 8000, leadMs: 3000 }), `${name}: a dolly with the lens pulling back, got ${JSON.stringify(lastMove())}`);
  await settle();
  await t(page, 'board-techniques').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, `studio-4-techniques-${name}.png`) });
  // An app from before 13 Dec is told apart and not offered what it would ignore.
  const v = state.pairings[0].device.v; state.pairings[0].device = { ...state.pairings[0].device, v: 1 }; await page.waitForTimeout(5600);
  expect(await t(page, 'tech-do').isDisabled() && (await t(page, 'tech-status').innerText()).includes('older Loudentify app'), `${name}: an older app on the phone is said, and the button is off`);
  state.pairings[0].device = { ...state.pairings[0].device, v }; await page.waitForTimeout(5600);

  // Thumbs on the cut on air (20 Dec): one press, named by the cut's number in the show; a new cut is a new question.
  const thumbs = () => state.calls.filter((c) => c.thumbs).map((c) => c.thumbs);
  const seqNow = state.program.cutSeq;
  await t(page, 'board-thumb-good').click(); await page.waitForTimeout(300);
  expect(thumbs().at(-1)?.verdict === 'good' && thumbs().at(-1).cut_seq === seqNow && await attr('board-thumb-good', 'aria-pressed') === 'true', `${name}: Good cut marks the cut on air by its number, got ${JSON.stringify(thumbs().at(-1))} for cut ${seqNow}`);
  await t(page, 'board-thumb-bad').click(); await page.waitForTimeout(300);
  await t(page, 'board-thumb-reason-too-early').click(); await page.waitForTimeout(300);
  expect(thumbs().at(-1)?.verdict === 'bad' && thumbs().at(-1).reason === 'too-early' && (await t(page, 'board-thumb-line').innerText()).includes('with the reason'), `${name}: Bad cut, then why, got ${JSON.stringify(thumbs().at(-1))}`);
  const thumbBox = await t(page, 'board-thumb-good').boundingBox();
  expect(thumbBox && thumbBox.height >= 44, `${name}: the thumbs are big enough to press, got ${thumbBox && thumbBox.height}`);

  // End performance (20 Dec): back to the main camera, nobody cutting, and the thumbs go.
  await t(page, 'board-perform-end').click(); await page.waitForTimeout(400);
  expect(program().at(-1)?.perform === 'end' && !perfNow().on && state.program.cut === 'main' && await attr('board-program', 'data-showing') === 'contestant-a-1', `${name}: End performance ends it on the main camera, got ${JSON.stringify(program().at(-1))} ${state.program.cut}`);
  expect((await t(page, 'board-perform-line').innerText()).startsWith('Performance 1 has ended') && await t(page, 'board-thumbs').count() === 0 && await t(page, 'board-perform-go').count() === 1, `${name}: the board says it has ended and offers Perform again`);
  expect((await t(page, 'board-live').innerText()).startsWith('LIVE') && !state.calls.some((c) => c.end), `${name}: ending a performance is not ending the show`);

  // The track's cue sheet (14 Dec): this computer plays the track, so it follows the sheet: the cut, the look and the technique.
  // Since 20 Dec the sheet cuts a performance that was given to it: load the track, Perform, My saved cuts.
  const cutBefore = state.program.cut;
  const cued = { cues: [
    { timestamp_ms: 0, shot_type: 'wide', slot_role: 'main' },
    { timestamp_ms: 2000, shot_type: 'closeUp', slot_role: 'close', technique: { kind: 'bop', preset: 'hard', direction: 'up-down', bpm: 96, durationMs: 8000 }, look: 'film' },
    { timestamp_ms: 9000, shot_type: 'wide', slot_role: 'side', technique: { kind: 'size', size: 'close' } },
  ] };
  await page.evaluate((sheet) => { globalThis.__track = { at: 0, playing: false }; globalThis.__setSheet(sheet); }, cued);
  await page.waitForTimeout(400);
  await t(page, 'board-perform-go').click(); await page.waitForTimeout(250);
  expect(!(await t(page, 'board-perform-cue').isDisabled()), `${name}: with a cued track loaded, saved cuts can be chosen`);
  await t(page, 'board-perform-cue').click(); await page.waitForTimeout(400);
  expect(perfNow().on && perfNow().n === 2 && perfNow().direction === 'cue' && (await t(page, 'board-perform-line').innerText()).startsWith('Your saved cuts are cutting'), `${name}: performance 2 is given to the saved cuts, got ${JSON.stringify(perfNow())}`);
  await page.evaluate(() => { globalThis.__track = { at: 0.5, playing: true }; });
  await page.waitForTimeout(700);
  expect(state.program.cut === 'main' && state.program.mode === 'auto', `${name}: the first cue cuts to Main and the show stays on Auto, got ${state.program.cut} ${state.program.mode} (was ${cutBefore})`);
  const controlsBefore = state.calls.filter((c) => c.action === 'control').length;
  await page.evaluate(() => { globalThis.__track.at = 2.3; });
  await page.waitForTimeout(700);
  const cueCall = program().at(-1);
  expect(cueCall?.by === 'cue' && cueCall.take === 'close' && cueCall.look?.lut === 'film' && cueCall.look?.camera === 'close', `${name}: a cue asks for its cut and its look in one request, as a cue, got ${JSON.stringify(cueCall)}`);
  expect(state.program.cut === 'close' && state.program.mode === 'auto' && state.program.looks.close?.lut === 'film', `${name}: the Close camera is on air in Film, still on Auto`);
  const cueTech = state.calls.filter((c) => c.action === 'control').at(-1);
  expect(state.calls.filter((c) => c.action === 'control').length === controlsBefore + 1 && cueTech.role === 'close' && cueTech.technique?.kind === 'bop' && !cueTech.id, `${name}: and its technique is asked of the Close camera by what it is, got ${JSON.stringify(cueTech)}`);
  expect(state.pairings[0].remote.move?.type === 'bop' && state.pairings[0].remote.move.bpm === 96 && state.pairings[0].remote.move.strength === 1.5, `${name}: the phone is handed a hard bop at 96`);
  // Each cue once: the track playing on does not ask again.
  await page.evaluate(() => { globalThis.__track.at = 4; }); await page.waitForTimeout(700);
  expect(state.calls.filter((c) => c.action === 'control').length === controlsBefore + 1, `${name}: a cue is followed once`);
  // A cue for a camera that is not here is skipped, with its technique.
  await page.evaluate(() => { globalThis.__track.at = 9.5; }); await page.waitForTimeout(700);
  expect(state.program.cut === 'close' && state.calls.filter((c) => c.action === 'control').length === controlsBefore + 1, `${name}: a cue for a camera that is not sending changes nothing`);
  // By hand means by hand: on Manual the sheet waits.
  await page.evaluate(() => { globalThis.__track = { at: 0, playing: false }; globalThis.__setSheet(null); });
  state.pairings[0].device = { ...state.pairings[0].device, seq: state.pairings[0].remote.seq };

  // Add camera (13 Dec): a choice of Main, Close and Side, the connected one marked, a code for the one chosen.
  await t(page, 'board-add-camera').click(); await page.waitForTimeout(600);
  const invite = state.calls.find((c) => c.action === 'invite');
  expect(invite && invite.context === 'show' && invite.show_id === 'show-1' && invite.room === 'show-abc', `${name}: Add camera makes a code for this show, got ${JSON.stringify(invite)}`);
  expect(invite && invite.role === 'wide', `${name}: on a computer the first phone is offered as the Main camera, got ${invite && invite.role}`);
  expect((await t(page, 'board-add-panel-code').innerText()).replace(/\s/g, '') === 'ABC2K9', `${name}: and shows it`);
  expect(await t(page, 'board-add-panel-choice-close').isDisabled() && (await t(page, 'board-add-panel-choice-close').innerText()).includes('in use'), `${name}: Close is connected already, so it is marked and cannot be chosen`);
  expect((await t(page, 'board-add-panel-role').innerText()) === 'Main camera', `${name}: the panel says which camera the phone will be`);
  await t(page, 'board-add-panel-choice-side').click(); await page.waitForTimeout(600);
  const invites = state.calls.filter((c) => c.action === 'invite');
  expect(invites.at(-1).role === 'side' && (await t(page, 'board-add-panel-role').innerText()) === 'Side camera', `${name}: choosing Side makes a code for a Side camera, got ${invites.at(-1).role}`);
  const withdrawn = state.calls.filter((c) => c.action === 'revoke').at(-1);
  expect(withdrawn && withdrawn.unused === true && withdrawn.id === 'code-wide', `${name}: and withdraws the unused Main code, only as a code, got ${JSON.stringify(withdrawn)}`);
  await page.screenshot({ path: path.join(OUT, `studio-5-add-camera-${name}.png`) });
  await t(page, 'board-add-panel-done').click();

  // A change the server refuses is put back and said.
  state.fail = true;
  const showing = await attr('board-program', 'data-showing');
  await t(page, showing === 'contestant-a-1' ? 'board-feed-close' : 'board-feed-main').click(); await page.waitForTimeout(150);
  await t(page, 'board-take').click(); await page.waitForTimeout(450);
  expect(await attr('board-program', 'data-showing') === showing && await t(page, 'board-said').count() === 1, `${name}: a refused change is put back and said`);
  state.fail = false;

  if (name === 'laptop') {
    await page.locator('h1').click();
    await page.keyboard.press('2'); await page.waitForTimeout(150);
    expect(await attr('board-preview', 'data-showing') === 'camfeed-a-close-2', 'laptop: the 2 key lines up the second camera');
    await page.keyboard.press('a'); await page.waitForTimeout(300);
    expect(['auto', 'manual'].includes(program().at(-1)?.mode), 'laptop: the A key switches Auto and Manual');
  } else {
    expect(await page.locator('.v-board-jump a').count() === 8, 'phone: a row of buttons jumps to each section');
    const small = await page.evaluate(() => [...document.querySelectorAll('.v-board button, .v-board a, .v-board input[type=range]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5) && !e.closest('[data-testid="pretend-desk"]') && !e.closest('.v-board-feeds'); }).map((e) => `${e.tagName}:${(e.innerText || e.getAttribute('aria-label') || '').slice(0, 24)}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    expect(small.length === 0, `phone: every control is at least 44px, got ${small.join(' | ')}`);
  }
  await page.screenshot({ path: path.join(OUT, `studio-2-${name}.png`), fullPage: true });

  // End show: a tap does nothing, a hold ends it.
  await t(page, 'end-show').scrollIntoViewIfNeeded();
  await t(page, 'end-show').click(); await page.waitForTimeout(300);
  expect(!state.ended, `${name}: a tap on End show does not end it`);
  const box = await t(page, 'end-show').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(1900); await page.mouse.up(); await page.waitForTimeout(300);
  expect(state.ended && await page.evaluate(() => globalThis.__went) === '/artist/post-show/show-1', `${name}: holding it ends the show and goes to the after-show screen`);
  await page.close();
}

// Before the show: a countdown, this computer's camera, Go live now.
reset({ live: false });
{
  const page = await open(1366, 800, 'before', { people: [] });
  expect(await t(page, 'board-before').count() === 1 && (await t(page, 'board-live').innerText()) === 'NOT LIVE YET', 'before: the board waits, with a countdown');
  expect(await attr0(page, 'studio-board', 'data-part') === 'waiting', 'before: nothing is being sent yet');
  expect(await t(page, 'pretend-desk').count() === 1 && await attr0(page, 'pretend-desk', 'data-phase') === 'soundcheck', 'before: the sound desk is in its sound-check phase');
  expect(await t(page, 'board-push-prompt').isDisabled(), 'before: a prompt cannot be pushed until the show is live');
  await page.screenshot({ path: path.join(OUT, 'studio-0-before.png') });
  await t(page, 'go-live-now').click(); await page.waitForTimeout(3600);
  expect(state.calls.some((c) => c.goLive) && (await t(page, 'board-live').innerText()).startsWith('LIVE'), 'before: Go live now starts the show and the board goes live');
  await page.close();
}
// The director's next cut is due in 700 ms: the board sends a heartbeat then, not three seconds later.
reset();
{
  const page = await open(1366, 800, 'due', { people: PEOPLE });
  let ticks = 0; page.on('request', (r) => { if (/\/tick$/.test(r.url())) ticks += 1; });
  state.director = { reason: 'holding', dueInMs: 700 };
  const start = ticks;
  for (let i = 0; i < 40 && ticks === start; i += 1) await page.waitForTimeout(100);   // the ordinary heartbeat that brings the due time
  const heard = ticks; const t0 = Date.now();
  for (let i = 0; i < 20 && ticks === heard; i += 1) await page.waitForTimeout(100);
  const took = Date.now() - t0;
  expect(ticks > heard && took < 1500, `due: a heartbeat was sent when the cut fell due, not three seconds later (after ${took} ms)`);
  // The pretend server never makes the cut. The board must not ask again and again for it.
  const after = ticks; await page.waitForTimeout(2000);
  expect(ticks - after <= 1, `due: at most one extra heartbeat per shot, got ${ticks - after} more in two seconds`);
  await page.close();
}
// A Versus: both artists on the stage, and the controls they share.
reset({ versus: true, view: 'a_performing' });
{
  const page = await open(1366, 800, 'versus', { people: [['contestant-a-1', { mic: true }], ['contestant-b-1', { mic: true }]] });
  expect(await t(page, 'board-stage').count() === 1 && await t(page, 'versus-controls').count() === 1, 'versus: the board has its Stage section');
  expect((await t(page, 'board-on-air').innerText()).includes('KOFI PERFORMING'), `versus: the picture says who is performing, got ${await t(page, 'board-on-air').innerText()}`);
  expect(await page.evaluate(() => document.querySelectorAll('[data-testid="board-program"] canvas, [data-testid="board-program"] video').length >= 1), 'versus: the stage is drawn');
  expect(await t(page, 'board-feed-main').count() === 1 && await page.locator('[data-testid="board-feeds"] button').count() === 1, 'versus: the cameras listed are this artist\'s own');
  expect(await t(page, 'perform').getAttribute('aria-pressed') === 'true', 'versus: artist A is on stage');
  await t(page, 'conversation').click(); await page.waitForTimeout(400);
  expect(state.calls.some((c) => c.versus === 'conversation') && (await t(page, 'board-on-air').innerText()).includes('CONVERSATION'), 'versus: Conversation is immediate');
  state.request = { id: 'r1', from_slot: 'b', to_slot: 'a' };
  await page.waitForTimeout(3400);
  expect(await t(page, 'stage-request').count() === 1 && (await t(page, 'stage-request').innerText()).includes('Nia wants to perform'), 'versus: the other artist\'s request is shown');
  await t(page, 'handover').click(); await page.waitForTimeout(400);
  expect(state.calls.some((c) => c.answer === 'handover') && await t(page, 'stage-request').count() === 0, 'versus: handing over answers it');
  await page.screenshot({ path: path.join(OUT, 'studio-3-versus.png') });
  await page.close();
}
// A phone is performing: this computer is the controller only.
reset();
{
  const page = await open(1366, 800, 'controller', { people: PEOPLE, publish: { phase: 'idle', elsewhere: true } });
  expect(await attr0(page, 'studio-board', 'data-part') === 'controller' && (await t(page, 'board-part').innerText()).includes('sends no picture and no sound'), 'controller: the board says this computer only controls');
  expect(await t(page, 'board-sound-none').count() === 1 && await t(page, 'pretend-desk').count() === 0, 'controller: the sound desk stays on the device that has the sound');
  expect(await t(page, 'board-feed-main').count() === 1 && await t(page, 'board-take').count() === 1, 'controller: the cameras and Take are all there');
  await t(page, 'publish-takeover').click(); await page.waitForTimeout(100);
  expect(await page.evaluate(() => globalThis.__tookOver === true), 'controller: the show can be performed from this computer instead');
  await page.close();
}
async function attr0(page, id, a) { return t(page, id).getAttribute(a); }

await browser.close(); server.close();
console.log(problems.length ? problems.join('\n') : 'ALL GOOD');
console.log(`${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
