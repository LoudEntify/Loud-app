// Runs the website's room player (lib/player/liveRoom.js) in a real
// browser against a pretend LiveKit, with the browser's own rule about
// sound switched on. It checks the things a viewer would notice:
// a picture, the right camera, "Tap for sound" when the browser says
// no, the picture following a cut, a camera leaving, the connection
// dropping and coming back by itself, and Versus as two pictures.
//
// It is not LiveKit and it is not a phone. What it proves is that the
// player does the right thing with what LiveKit tells it.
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
  if (req.url.startsWith('/api/token')) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ token: 't', url: 'wss://pretend' })); return; }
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

// ── a solo show ───────────────────────────────────────────────
{
  const page = await newPage({ show: SHOW, people: [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', {}]] });
  // Nothing is asked of the page until the sound has been tried: asking
  // counts as a touch, and the point is what happens without one.
  await page.waitForTimeout(1200);
  const untouched = { button: await soundButton(page), sounds: await sounds(page) };
  let v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1', `solo: the main camera is on screen, got ${JSON.stringify(v)}`);
  expect(v[0]?.live, 'solo: and it is a moving picture');
  expect(v[0]?.width === '100%' && v[0]?.height === '100%', 'solo: filling the frame');
  expect((await notice(page)) === '', `solo: nothing is written over a picture, got "${await notice(page)}"`);
  expect((await page.evaluate(() => globalThis.__states)).includes('playing'), 'solo: it reports playing, so the viewer is counted');
  expect((await page.evaluate(() => globalThis.__src.positionMs())) >= 60000, 'solo: where the viewer is in the show comes from when it started');

  // Sound. The frame asked for it a moment after mounting, with nobody
  // having touched the page.
  let s = untouched.sounds;
  expect(s.length === 1 && s[0].who === 'contestant-a-1', `sound: the artist's sound is there, got ${JSON.stringify(s)}`);
  expect(untouched.button, 'sound: the browser said no, so "Tap for sound" is offered');
  expect(s[0]?.muted === true, `sound: and meanwhile it is kept running silently, not left half on, got ${JSON.stringify(s)}`);
  v = await shown(page);
  expect(v[0]?.live, 'sound: the picture does not wait for the sound');
  await page.screenshot({ path: path.join(OUT, '1-tap-for-sound.png') });
  await page.mouse.click(200, 300);        // any touch, anywhere
  await page.waitForTimeout(500);
  expect(!(await soundButton(page)), 'sound: one touch anywhere and the button is gone');
  s = await sounds(page);
  expect(s[0] && !s[0].muted && !s[0].paused, `sound: and the artist is heard, got ${JSON.stringify(s)}`);

  // The artist cuts to the close camera: the server writes it on the room.
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); r.metadata = JSON.stringify({ cut: 'close' }); r.emit('roomMetadataChanged'); });
  await page.waitForTimeout(300);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'camfeed-a-close-2', `cut: the picture follows the artist's cut, got ${JSON.stringify(v)}`);

  // The close camera's phone dies while it is on air.
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); const p = r.remoteParticipants.get('camfeed-a-close-2'); r.remoteParticipants.delete('camfeed-a-close-2'); globalThis.__world.people = globalThis.__world.people.filter((x) => x !== p); r.emit('participantDisconnected', p); });
  await page.waitForTimeout(300);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1', `camera lost: back to the main camera, never an empty screen, got ${JSON.stringify(v)}`);
  expect((await notice(page)) === '', 'camera lost: and no message, because there is a picture');

  // A short drop that LiveKit mends itself.
  await page.evaluate(() => globalThis.__world.rooms.at(-1).emit('reconnecting'));
  await page.waitForTimeout(150);
  expect((await notice(page)) === 'Reconnecting', `short drop: it says Reconnecting, got "${await notice(page)}"`);
  await page.evaluate(() => globalThis.__world.rooms.at(-1).emit('reconnected'));
  await page.waitForTimeout(150);
  expect((await notice(page)) === '', 'short drop: and stops saying it when it is back');

  // A long drop: LiveKit gives up. Nobody touches anything.
  const roomsBefore = await page.evaluate(() => globalThis.__world.rooms.length);
  await page.evaluate(() => { globalThis.__world.down = true; const r = globalThis.__world.rooms.at(-1); r.open = false; r.emit('disconnected', 'signal lost'); });
  await page.waitForTimeout(2500);
  expect((await notice(page)) === 'Reconnecting', `long drop: it says Reconnecting, got "${await notice(page)}"`);
  expect((await page.evaluate(() => globalThis.__world.rooms.length)) >= roomsBefore + 2, 'long drop: and it is trying, again and again');
  expect((await page.evaluate(() => document.querySelectorAll('#box button').length)) === 1 && !(await soundButton(page)), 'long drop: there is no button to press to get the show back');
  await page.screenshot({ path: path.join(OUT, '2-reconnecting.png') });
  // The network returns. The browser says so, and the player does not wait out its timer.
  await page.evaluate(() => { globalThis.__world.down = false; window.dispatchEvent(new Event('online')); });
  await page.waitForTimeout(700);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && v[0].live, `long drop: the picture is back by itself, got ${JSON.stringify(v)}`);
  expect((await notice(page)) === '', 'long drop: and the message is gone');
  s = await sounds(page);
  expect(s.length === 1 && !s[0].muted && !s[0].paused, `long drop: and the sound is back without another touch, got ${JSON.stringify(s)}`);
  const open = await page.evaluate(() => globalThis.__world.rooms.filter((r) => r.open).length);
  expect(open === 1, `long drop: exactly one connection is open afterwards, got ${open}`);

  // The artist's phone drops out of the room but the viewer is still in it.
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); const p = r.remoteParticipants.get('contestant-a-1'); r.remoteParticipants.delete('contestant-a-1'); r.emit('participantDisconnected', p); });
  await page.waitForTimeout(200);
  expect((await notice(page)).startsWith('Waiting for the artist'), `artist gone: it says it is waiting, got "${await notice(page)}"`);
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); const p = globalThis.__world.people[0]; r.remoteParticipants.set(p.identity, p); r.emit('trackSubscribed', p.videoTrackPublications.values().next().value.track, null, p); });
  await page.waitForTimeout(300);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && (await notice(page)) === '', 'artist back: the picture returns the moment they do');

  // Leaving: nothing left behind, and nothing still trying.
  await page.evaluate(() => globalThis.__src.destroy());
  await page.waitForTimeout(300);
  const left = await page.evaluate(() => ({ inBox: document.querySelectorAll('#box *').length, open: globalThis.__world.rooms.filter((r) => r.open).length, rooms: globalThis.__world.rooms.length }));
  expect(left.inBox === 0 && left.open === 0, `leaving: nothing left on the page and no connection open, got ${JSON.stringify(left)}`);
  await page.evaluate(() => { globalThis.__world.down = true; });
  await page.waitForTimeout(1500);
  expect((await page.evaluate(() => globalThis.__world.rooms.length)) === left.rooms, 'leaving: and it has stopped trying');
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
  const page = await newPage({ show: SHOW, people: [['contestant-a-1', { mic: true }], ['camfeed-a-close-2', {}], ['camfeed-a-side-3', {}]] });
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

// ── Versus ────────────────────────────────────────────────────
{
  const page = await newPage({ show: { ...SHOW, performance_mode: 'versus' }, people: [['contestant-a-1', { mic: true }], ['contestant-b-2', { mic: true }]], metadata: JSON.stringify({ cut: 'main', versusView: 'conversation' }) });
  await page.waitForTimeout(1200);
  let v = await shown(page);
  expect(v.length === 2 && v[0].camera === 'contestant-a-1' && v[1].camera === 'contestant-b-2', `versus: both artists are on screen, got ${JSON.stringify(v)}`);
  expect(v[0]?.height === '50%' && v[1]?.top === '50%', `versus: one above the other, got ${JSON.stringify(v)}`);
  expect((await sounds(page)).length === 2, 'versus: and both are heard');
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); r.metadata = JSON.stringify({ cut: 'main', versusView: 'b_performing' }); r.emit('roomMetadataChanged'); });
  await page.waitForTimeout(300);
  v = await shown(page);
  expect(v.length === 2 && v[0].camera === 'contestant-b-2' && v[0].width === '100%' && v[1].camera === 'contestant-a-1' && v[1].z === '1', `versus: B full, A in the corner on top, got ${JSON.stringify(v)}`);
  expect(parseFloat(v[1]?.left) > 50 && parseFloat(v[1]?.top) > 50 && parseFloat(v[1]?.left) + parseFloat(v[1]?.width) <= 100, 'versus: the corner is lower right and inside the frame');
  await page.screenshot({ path: path.join(OUT, '3-versus-corner.png') });
  // One artist's phone goes: the other fills the screen.
  await page.evaluate(() => { const r = globalThis.__world.rooms.at(-1); const p = r.remoteParticipants.get('contestant-b-2'); r.remoteParticipants.delete('contestant-b-2'); r.emit('participantDisconnected', p); });
  await page.waitForTimeout(300);
  v = await shown(page);
  expect(v.length === 1 && v[0].camera === 'contestant-a-1' && v[0].width === '100%', `versus: one artist gone, the other fills the screen, got ${JSON.stringify(v)}`);
  await page.close();
}

await browser.close(); server.close();
console.log(problems.length ? problems.join('\n') : 'ALL GOOD');
console.log(`${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
