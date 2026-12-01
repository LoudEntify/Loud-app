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
const shown = (page) => page.evaluate(() => [...document.querySelectorAll('#box video')].filter((v) => v.style.display !== 'none').map((v) => ({ camera: v.dataset.camera || null, left: v.style.left, top: v.style.top, width: v.style.width, height: v.style.height, z: v.style.zIndex, live: v.readyState >= 2 && !v.paused })));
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
