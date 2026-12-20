// Walks kit check in Chromium. See build.mjs for what this is and is not.
// Playwright comes from the repo's own devDependencies; it needs its
// browser once (`npx playwright install chromium`). PLAYWRIGHT_PATH
// points at another copy that already has one.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
import path from 'node:path';
import fs from 'node:fs';
const H = path.dirname(new URL(import.meta.url).pathname);
const SHOTS = path.join(H, 'out/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const url = 'file://' + path.join(H, 'out/index.html');
const problems = [];
const browser = await chromium.launch();

async function open({ width = 390, height = 844, phone = {}, keep = false } = {}, ctx = null) {
  const context = ctx || await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/BackHandler is not supported on web/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
  await page.addInitScript((p) => { globalThis.__phone = { available: true, current: true, meterOpen: false, monitor: false, level: 0.2, track: null, playing: false, pos: 0, sync: null, calls: [], ...p }; }, phone);
  await page.goto(url);
  await page.waitForTimeout(700);
  return { page, context };
}
const t = (page, id) => page.locator(`[data-testid="${id}"]`);
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const calls = (page, name) => page.evaluate((n) => globalThis.__phone.calls.filter((c) => c[0] === n), name);
const expect = (cond, msg) => { if (!cond) problems.push(`EXPECT FAILED: ${msg}`); };

/** No two tappable things overlap, and each is at least 44 high. */
async function tapCheck(page, label) {
  const boxes = await page.evaluate(() => [...document.querySelectorAll('[role="button"],[role="switch"],[role="radio"],input')]
    .filter((e) => e.offsetParent !== null && !e.getAttribute('aria-disabled'))
    .map((e) => { const r = e.getBoundingClientRect(); return { id: e.getAttribute('data-testid') || e.getAttribute('aria-label') || e.textContent.slice(0, 20), x: r.x, y: r.y, w: r.width, h: r.height }; })
    .filter((b) => b.w > 0 && b.h > 0));
  const vw = page.viewportSize().width; const vh = page.viewportSize().height;
  for (const b of boxes) {
    if (b.h < 43.5 && !/switch/.test(b.id)) problems.push(`${label}: "${b.id}" is only ${Math.round(b.h)}px high`);
    if (b.x < -0.5 || b.x + b.w > vw + 0.5) problems.push(`${label}: "${b.id}" runs off the side (${Math.round(b.x)}..${Math.round(b.x + b.w)})`);
  }
  for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
    const a = boxes[i]; const b = boxes[j];
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x); const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) problems.push(`${label}: "${a.id}" overlaps "${b.id}" by ${Math.round(ox)}x${Math.round(oy)}`);
  }
  // The footer is on screen.
  for (const id of ['kit-previous']) { const el = t(page, id); if (await el.count()) { const r = await el.boundingBox(); if (!r || r.y + r.height > vh + 0.5) problems.push(`${label}: Previous/Next are off the bottom`); } }
  return boxes.length;
}

// ── A: the walk, fresh ────────────────────────────────────────
{
  const { page, context } = await open({ phone: { remotes: ['camfeed-a-close-2222'] } });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  expect(await t(page, 'kit-view-steps-camera').count() === 1, 'fresh artist lands on step 1');
  expect((await t(page, 'kit-camera-state').innerText()).includes('Picture looks good'), 'camera step says picture looks good');
  await shot(page, 'A1-camera'); await tapCheck(page, 'camera');
  expect(await t(page, 'kit-previous').getAttribute('aria-disabled') === 'true', 'Previous is disabled on step 1');
  await t(page, 'kit-zoom-in').click(); await page.waitForTimeout(250);
  expect((await t(page, 'kit-zoom-value').innerText()) === '1.5x', `zoom shows 1.5x after one press, got ${await t(page, 'kit-zoom-value').innerText()}`);
  expect((await calls(page, 'setZoom')).some((c) => c[1] === 1.5), 'the camera was asked for 1.5x');
  await t(page, 'kit-rotate').click(); await page.waitForTimeout(150);
  expect((await calls(page, 'setTurned')).length === 1, 'rotate reached the camera without a restart');
  const before = (await calls(page, 'CameraSession')).length;
  await t(page, 'kit-flip').click(); await page.waitForTimeout(600);
  const after = await calls(page, 'CameraSession');
  expect(after.length === before + 1 && after.at(-1)[1].flip === 'on' && after.at(-1)[1].zoom === 1.5 && after.at(-1)[1].turned === true, `flip restarted the camera with flip on and kept zoom and turn: ${JSON.stringify(after.at(-1))}`);
  await shot(page, 'A1b-camera-set');
  await t(page, 'kit-facing-front').click(); await page.waitForTimeout(700);
  expect((await t(page, 'kit-zoom-value').innerText()) === '1.0x', 'changing lens goes back to 1.0x');
  expect((await calls(page, 'CameraSession')).at(-1)[1].facing === 'front', 'front lens opened');
  expect((await calls(page, 'CameraSession')).at(-1)[1].flip === 'off', 'flip on a front lens is "off"');
  await t(page, 'kit-facing-back').click(); await page.waitForTimeout(700);
  await t(page, 'kit-flip').click(); await page.waitForTimeout(600); // un-flip

  await t(page, 'kit-next').click(); await page.waitForTimeout(300);
  expect(await t(page, 'kit-view-steps-cameras').count() === 1, 'Next goes to cameras');
  expect((await t(page, 'kit-cameras-state').innerText()).includes('2 cameras ready'), `cameras line: ${await t(page, 'kit-cameras-state').innerText()}`);
  await shot(page, 'A2-cameras'); await tapCheck(page, 'cameras');
  await t(page, 'kit-camera-tile-camfeed-a-close-2222').click(); await page.waitForTimeout(200);
  expect((await page.locator('[data-testid="kit-canvas"]').innerText()).includes('camfeed-a-close-2222'), 'tapping a camera puts it on the canvas');
  await shot(page, 'A2b-cameras-remote');
  await t(page, 'kit-open-on-this').click(); await page.waitForTimeout(300);
  expect(await t(page, 'kit-opening-on').count() === 1, 'opening cut was saved to the close camera');
  await t(page, 'kit-add-camera').click(); await page.waitForTimeout(300);
  expect(await t(page, 'kit-add-camera-panel').count() === 1, 'Add camera opens the code on the same picture');
  await t(page, 'kit-add-cancel').click(); await page.waitForTimeout(200);
  // a camera joins late
  await page.evaluate(() => { const id = 'camfeed-a-side-3333'; const pub = { track: {}, isMuted: false }; globalThis.__room.remoteParticipants.set(id, { identity: id, videoTrackPublications: new Map([[id, pub]]) }); globalThis.__room._emit('participantConnected'); });
  await page.waitForTimeout(200);
  expect(await t(page, 'kit-camera-tile-camfeed-a-side-3333').count() === 1, 'a camera that joins later appears');

  await t(page, 'kit-next').click(); await page.waitForTimeout(1200);
  expect(await t(page, 'kit-view-steps-mic').count() === 1, 'Next goes to mic');
  expect((await page.locator('[data-testid="kit-canvas"]').innerText()).includes('camfeed-a-wide-me'), 'the canvas is back on this device after the cameras step');
  expect(await t(page, 'kit-canvas-dim').count() === 1, 'picture is dimmed on the mic step');
  expect(await t(page, 'kit-mic-meter').count() === 1, 'the level meter is drawn');
  await page.waitForTimeout(3500);
  await shot(page, 'A3-mic'); await tapCheck(page, 'mic');
  const micLine = await t(page, 'kit-mic-state').innerText();
  await t(page, 'hear-yourself-switch').click(); await page.waitForTimeout(500);
  expect((await calls(page, 'setVoiceMonitor')).some((c) => c[1] === true), 'Hear yourself reached the phone');
  expect((await calls(page, 'api')).some((c) => c[2] === '/api/artist/audio' && c[1] === 'GET'), 'the saved sound was loaded before the monitor');
  await shot(page, 'A3b-mic-monitor');

  await t(page, 'kit-next').click(); await page.waitForTimeout(400);
  expect(await page.evaluate(() => globalThis.__phone.monitor) === true, 'the monitor is still on at the track step');
  expect((await t(page, 'kit-track-state').innerText()).includes('No track for this show'), 'no track is fine');
  await shot(page, 'A4-track-none'); await tapCheck(page, 'track-none');
  await page.evaluate(() => globalThis.__backing.load({ path: 'file:///t1', trackId: 't1', rowHash: 'abc', fileHash: 'abc', headphones: 'bluetooth', title: 'Korey - No Other Name (1)' }));
  await page.waitForTimeout(400);
  expect((await t(page, 'kit-track-title').innerText()) === 'Korey - No Other Name (1)', 'the cued track is named');
  expect((await t(page, 'kit-track-state').innerText()).includes('Not synced yet'), 'Bluetooth with no measurement warns');
  await shot(page, 'A4b-track-bt'); await tapCheck(page, 'track');
  await t(page, 'kit-track-play').click(); await page.waitForTimeout(700);
  expect(await page.evaluate(() => globalThis.__phone.playing) === true, 'Play reached the phone');
  expect((await t(page, 'kit-track-play').innerText()) === 'Pause', 'the button says Pause while playing');
  await t(page, 'kit-track-play').click(); await page.waitForTimeout(300);
  // leaving the track step stops the track
  await t(page, 'kit-track-play').click(); await page.waitForTimeout(400);
  await t(page, 'kit-previous').click(); await page.waitForTimeout(500);
  expect(await page.evaluate(() => globalThis.__phone.playing) === false, 'leaving the track step stops the track');
  await t(page, 'kit-next').click(); await page.waitForTimeout(300);
  expect((await t(page, 'kit-track-play').innerText()) === 'Play', 'and it is still cued when you come back');

  // sync
  await t(page, 'kit-sync-open').click(); await page.waitForTimeout(300);
  await shot(page, 'B1-sync-idle'); await tapCheck(page, 'sync-idle');
  await t(page, 'kit-sync-start').click(); await page.waitForTimeout(1300);
  const count = Number(await t(page, 'kit-sync-count').innerText());
  expect(count >= 2 && count <= 12, `the click count moves (saw ${count})`);
  await shot(page, 'B2-sync-running'); await tapCheck(page, 'sync-running');
  await page.waitForTimeout(3200);
  expect(await t(page, 'kit-sync-done').count() === 1, 'the run finishes');
  const line = await t(page, 'kit-sync-line').innerText();
  expect(/8[5-7] ms/.test(line), `the result says 86 ms: ${line}`);
  await shot(page, 'B3-sync-done'); await tapCheck(page, 'sync-done');
  await t(page, 'kit-sync-finish').click(); await page.waitForTimeout(300);
  expect((await t(page, 'kit-track-state').innerText()) .startsWith("In sync, 8"), `step 4 now says in sync: ${await t(page, 'kit-track-state').innerText()}`);
  await shot(page, 'A4c-track-synced');

  await t(page, 'kit-next').click(); await page.waitForTimeout(500);
  expect(await page.evaluate(() => globalThis.__phone.meterOpen) === false, 'the microphone is closed once past the track step');
  await shot(page, 'A5-phone'); await tapCheck(page, 'phone');
  await t(page, 'kit-dnd-open').click(); await page.waitForTimeout(200);
  await t(page, 'kit-dnd-confirm').click(); await page.waitForTimeout(200);
  await shot(page, 'A5b-phone-dnd');

  await t(page, 'kit-next').click(); await page.waitForTimeout(300);
  expect(await t(page, 'kit-view-steps-ready').count() === 1, 'Next goes to ready');
  await shot(page, 'A6-ready'); await tapCheck(page, 'ready');
  const rows = await page.locator('[data-testid^="kit-summary-"]').allInnerTexts();
  expect(rows.length === 5, 'five summary rows');
  // Change jumps back
  await t(page, 'kit-summary-mic').click(); await page.waitForTimeout(300);
  expect(await t(page, 'kit-view-steps-mic').count() === 1, 'Change on a summary row jumps to that step');
  for (let i = 0; i < 3; i += 1) { await t(page, 'kit-next').click(); await page.waitForTimeout(200); }

  // save setup
  await t(page, 'kit-save-setup').click(); await page.waitForTimeout(500);
  await shot(page, 'C1-save-sheet'); await tapCheck(page, 'save-sheet');
  expect((await t(page, 'kit-save-name').inputValue()) === 'Home studio, 3 cameras', `default name: ${await t(page, 'kit-save-name').inputValue()}`);
  await t(page, 'kit-save-name').fill('Friday rig');
  await t(page, 'kit-save-confirm').click(); await page.waitForTimeout(400);
  expect((await t(page, 'kit-setup-note').innerText()).includes('Saved as “Friday rig”'), 'saved note shows');
  await shot(page, 'C2-saved');

  // go live
  await t(page, 'kit-finish').click(); await page.waitForTimeout(400);
  expect((await calls(page, 'push')).some((c) => c[1] === '/artist/countdown/show1'), 'Go live saves and opens the countdown');
  const post = (await calls(page, 'api')).find((c) => c[2].includes('/kit-check'));
  expect(post && post[3].items.length === 7 && post[3].items.every((i) => ['ready', 'checking', 'fix', 'skipped'].includes(i.status)), `seven items posted with valid statuses: ${JSON.stringify(post?.[3]?.items?.map((i) => [i.item, i.status]))}`);

  // ── come back: saved setups ──
  await page.evaluate(() => { globalThis.__unmount(); });
  await page.waitForTimeout(200);
  await page.reload(); await page.waitForTimeout(1000);
  expect(await t(page, 'kit-setups').count() === 1, 'with a setup saved, kit check opens on the list');
  await shot(page, 'C3-setups'); await tapCheck(page, 'setups');
  await t(page, 'kit-setup-rename').click(); await page.waitForTimeout(200);
  await t(page, 'kit-setup-rename-input').fill('Friday rig, renamed');
  await shot(page, 'C3b-rename'); await tapCheck(page, 'rename');
  await t(page, 'kit-setup-rename-save').click(); await page.waitForTimeout(300);
  expect((await t(page, 'kit-setups').innerText()).includes('Friday rig, renamed'), 'rename sticks');
  await page.evaluate(() => { globalThis.__phone.calls.length = 0; });
  await t(page, 'kit-setup-use').click(); await page.waitForTimeout(1500);
  expect(await t(page, 'kit-view-steps-camera').count() === 1, 'Use goes to step 1');
  const note = await t(page, 'kit-setup-note').innerText();
  expect(note.startsWith('Loaded “Friday rig, renamed”. Go through'), `use note: ${note}`);
  expect(await page.evaluate(() => globalThis.__phone.track) === 'file:///t1', 'the track was cued again');
  expect((await calls(page, 'api')).some((c) => c[1] === 'PUT' && c[2] === '/api/artist/audio'), 'sound settings were put back');
  await shot(page, 'C4-used');
  // delete
  await page.reload(); await page.waitForTimeout(900);
  await t(page, 'kit-setup-delete').click(); await page.waitForTimeout(150);
  await shot(page, 'C5-delete-confirm'); await tapCheck(page, 'delete-confirm');
  await t(page, 'kit-setup-delete-confirm').click(); await page.waitForTimeout(300);
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('loud.kitSetups.v1') || '[]').length)) === 0, 'delete removes it from storage');
  await context.close();
}

// ── C: small phone, tallest steps ─────────────────────────────
{
  const { page, context } = await open({ width: 360, height: 640, phone: { remotes: ['camfeed-a-close-2222'] } });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  await shot(page, 'S1-camera'); await tapCheck(page, 'small camera');
  await t(page, 'kit-next').click(); await page.waitForTimeout(250); await shot(page, 'S2-cameras'); await tapCheck(page, 'small cameras');
  await t(page, 'kit-next').click(); await page.waitForTimeout(1500); await shot(page, 'S3-mic'); await tapCheck(page, 'small mic');
  await t(page, 'kit-next').click(); await page.waitForTimeout(250);
  await page.evaluate(() => globalThis.__backing.load({ path: 'file:///t1', trackId: 't1', rowHash: 'abc', fileHash: 'abc', headphones: 'wired', title: 'A much longer track title than usual, live at the hall' }));
  await page.waitForTimeout(400); await shot(page, 'S4-track'); await tapCheck(page, 'small track');
  await t(page, 'kit-next').click(); await page.waitForTimeout(250); await shot(page, 'S5-phone'); await tapCheck(page, 'small phone');
  await t(page, 'kit-next').click(); await page.waitForTimeout(250); await shot(page, 'S6-ready'); await tapCheck(page, 'small ready');
  await t(page, 'kit-save-setup').click(); await page.waitForTimeout(400); await shot(page, 'S7-save'); await tapCheck(page, 'small save');
  await context.close();
}

// ── D: things going wrong ─────────────────────────────────────
{
  const { page, context } = await open({ phone: { roomFails: true, noShow: true } });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  expect((await page.locator('[data-testid="kit-canvas"]').innerText()).includes('FALLBACK VIEWFINDER'), 'room failed: the fallback viewfinder shows');
  expect(await t(page, 'kit-camera-problem').count() === 1 && await t(page, 'kit-camera-retry').count() === 1, 'the reason and Try again are shown');
  expect(await t(page, 'kit-flip').getAttribute('aria-disabled') === 'true', 'flip is disabled without the capturer picture');
  await shot(page, 'D1-room-failed'); await tapCheck(page, 'room-failed');
  for (let i = 0; i < 5; i += 1) { await t(page, 'kit-next').click(); await page.waitForTimeout(200); }
  expect((await t(page, 'kit-finish').innerText()) === 'Finish kit check', 'with no show the button finishes rather than going live');
  await shot(page, 'D2-no-show');
  await context.close();
}
{
  const { page, context } = await open({ phone: { noCamera: true } });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  expect((await t(page, 'kit-camera-state').innerText()).includes('Allow camera access'), 'no permission says so');
  expect(await t(page, 'kit-camera-allow').count() === 1, 'with a button to allow it');
  await shot(page, 'D3a-allow'); await tapCheck(page, 'allow');
  for (let i = 0; i < 5; i += 1) { await t(page, 'kit-next').click(); await page.waitForTimeout(200); }
  expect(await t(page, 'kit-finish').getAttribute('aria-disabled') === 'true', 'no camera is the one thing that holds Go live back');
  expect((await t(page, 'kit-summary-cameras').innerText()).includes('No camera is sending'), 'and the cameras row does not count a device with no permission');
  await shot(page, 'D3-no-camera');
  await context.close();
}
// rapid lens changes: exactly one camera left open
{
  const { page, context } = await open({ phone: { camDelay: 300 } });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(1200);
  await t(page, 'kit-facing-front').click(); await page.waitForTimeout(40);
  await t(page, 'kit-facing-back').click(); await page.waitForTimeout(40);
  await t(page, 'kit-facing-front').click();
  await page.waitForTimeout(2500);
  const made = await calls(page, 'CameraSession'); const stopped = await calls(page, 'stop');
  expect(made.length - stopped.length === 1, `rapid lens changes leave exactly one camera open (opened ${made.length}, closed ${stopped.length})`);
  expect(made.at(-1)[1].facing === 'front', 'and it is the last one asked for');
  expect((await page.locator('[data-testid="kit-canvas"]').innerText()).includes('mirrored'), 'the front self-view is mirrored');
  await context.close();
}
// unmount closes the room and the mic
{
  const { page, context } = await open({});
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  await t(page, 'kit-next').click(); await t(page, 'kit-next').click(); await page.waitForTimeout(900);
  await page.evaluate(() => globalThis.__unmount()); await page.waitForTimeout(500);
  const made = await calls(page, 'CameraSession'); const stopped = await calls(page, 'stop');
  expect(made.length === stopped.length, `leaving kit check closes the camera (opened ${made.length}, closed ${stopped.length})`);
  expect(await page.evaluate(() => globalThis.__phone.meterOpen) === false, 'and the microphone');
  await context.close();
}

// ── E: Add camera, from kit check step 2 ──────────────────────
{
  const { page, context } = await open({});
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  await t(page, 'kit-next').click(); await page.waitForTimeout(250);
  await t(page, 'kit-add-camera').click(); await page.waitForTimeout(500);
  expect((await t(page, 'kit-add-code').innerText()) === 'ABC 2K9', `the code is shown spaced: ${await t(page, 'kit-add-code').innerText()}`);
  expect((await calls(page, 'api')).some((c) => c[3]?.action === 'invite' && c[3].role === 'close'), 'the first added camera is given Close without asking');
  expect(await t(page, 'kit-canvas-dim').count() === 1, 'the picture is dimmed behind the code');
  await shot(page, 'E1-add-camera'); await tapCheck(page, 'add-camera');
  // the other device joins
  await page.evaluate(() => { const id = 'camfeed-a-close-2222'; const pub = { track: {}, isMuted: false }; globalThis.__room.remoteParticipants.set(id, { identity: id, videoTrackPublications: new Map([[id, pub]]) }); globalThis.__room._emit('participantConnected'); });
  await page.waitForTimeout(400);
  expect(await t(page, 'kit-add-arrived').count() === 1, 'it says the camera connected');
  await shot(page, 'E2-arrived');
  await page.waitForTimeout(1500);
  expect(await t(page, 'kit-view-steps-cameras').count() === 1 && await t(page, 'kit-camera-tile-camfeed-a-close-2222').count() === 1, 'and goes back to step 2 with the new tile');
  await t(page, 'kit-add-camera').click(); await page.waitForTimeout(400);
  expect((await calls(page, 'api')).some((c) => c[3]?.action === 'invite' && c[3].role === 'side'), 'the next one is given Side');
  await t(page, 'kit-add-cancel').click(); await page.waitForTimeout(200);
  expect(await t(page, 'kit-view-steps-cameras').count() === 1, 'Cancel goes back');
  await page.evaluate(() => { const id = 'camfeed-a-side-3333'; const pub = { track: {}, isMuted: false }; globalThis.__room.remoteParticipants.set(id, { identity: id, videoTrackPublications: new Map([[id, pub]]) }); globalThis.__room._emit('participantConnected'); });
  await page.waitForTimeout(300);
  await t(page, 'kit-add-camera').click(); await page.waitForTimeout(300);
  expect(await t(page, 'kit-add-full').count() === 1, 'with three cameras it says that is all, in words');
  await shot(page, 'E3-full'); await tapCheck(page, 'add-full');
  await context.close();
}

// ── F: a device as a camera only ──────────────────────────────
for (const [w, h, tag] of [[390, 844, ''], [360, 640, '-small']]) {
  const { page, context } = await open({ width: w, height: h });
  await page.evaluate(() => localStorage.clear());
  await page.goto(url + '?screen=camera'); await page.waitForTimeout(800);
  expect(await t(page, 'camera-join').count() === 1, 'an ordinary device sees Join as a camera');
  await shot(page, `F1-join${tag}`); await tapCheck(page, `camera-join${tag}`);
  expect(await t(page, 'camera-join-typed').getAttribute('aria-disabled') === 'true', 'Join waits for a code');
  await page.evaluate(() => { globalThis.__phone.codeBad = true; });
  await t(page, 'camera-code').fill('abc 2k9'); await t(page, 'camera-join-typed').click(); await page.waitForTimeout(400);
  expect((await t(page, 'camera-join-error').innerText()).includes('expired'), 'a bad code is said in words');
  await page.evaluate(() => { globalThis.__phone.codeBad = false; });
  await t(page, 'camera-join-typed').click(); await page.waitForTimeout(700);
  expect(await t(page, 'camera-only').count() === 1, 'a good code makes this device a camera');
  expect((await t(page, 'camera-title').innerText()) === 'Close camera', 'it says which camera it is');
  expect((await page.locator('body').innerText()).includes('REHEARSAL'), 'and that this is rehearsal');
  await shot(page, `F2-camera${tag}`); await tapCheck(page, `camera-only${tag}`);
  await t(page, 'kit-zoom-in').click(); await page.waitForTimeout(250);
  expect((await t(page, 'kit-zoom-value').innerText()) === '1.5x', 'zoom works here');
  await t(page, 'kit-rotate').click(); await page.waitForTimeout(600);
  expect((await calls(page, 'CameraSession')).at(-1)[1].orientation === 'landscape', 'Rotate turns it on its side');
  // the artist goes live
  await page.evaluate(() => { globalThis.__phone.sessionAnswer = { ok: true, status: 200, data: { supported: true, token: 't3', url: 'wss://x', room: 'show-42', role: 'close', context: 'show', generation: 2 } }; });
  await page.waitForTimeout(4800);
  expect((await page.locator('body').innerText()).includes('ON AIR'), 'when the artist goes live it follows and says ON AIR');
  expect((await calls(page, 'CameraSession')).at(-1)[1].room === 'show-42', 'in the show room');
  await shot(page, `F3-on-air${tag}`);
  // closed and opened again
  await page.goto(url + '?screen=camera'); await page.waitForTimeout(1200);
  expect(await t(page, 'camera-only').count() === 1, 'closed and opened again it is still the camera');
  // stop
  await t(page, 'camera-stop').click(); await page.waitForTimeout(150);
  await shot(page, `F4-stop-confirm${tag}`); await tapCheck(page, `camera-stop${tag}`);
  await t(page, 'camera-stop-confirm').click(); await page.waitForTimeout(500);
  expect(await t(page, 'camera-join').count() === 1, 'Stop being a camera returns it to an ordinary device');
  expect(await page.evaluate(() => localStorage.getItem('loud.pairedCamera.v1')) === null, 'and forgets the pairing');
  const made = await calls(page, 'CameraSession'); const stopped = await calls(page, 'stop');
  expect(made.length === stopped.length, `with every camera closed (opened ${made.length}, closed ${stopped.length})`);
  // removed on the main device
  await t(page, 'camera-code').fill('ABC2K9'); await t(page, 'camera-join-typed').click(); await page.waitForTimeout(700);
  await page.evaluate(() => { globalThis.__phone.sessionAnswer = { ok: true, status: 200, data: { supported: true, revoked: true } }; });
  await page.waitForTimeout(4800);
  expect((await t(page, 'camera-stopped-line').innerText()).includes('removed on the main device'), 'removed on the main device: it stops and says why');
  await shot(page, `F5-removed${tag}`);
  await context.close();
}

// ── G: the chat box ───────────────────────────────────────────
for (const [w, h, tag] of [[390, 844, ''], [360, 640, '-small']]) {
  const { page, context } = await open({ width: w, height: h });
  await page.goto(url + '?screen=chat'); await page.waitForTimeout(600);
  expect(await page.locator('[data-testid="msg-1"] img').count() === 2, 'emoji in a message are drawn as pictures, and one outside the set stays a character');
  expect(await t(page, 'chat-send').getAttribute('aria-disabled') === 'true', 'the paper plane waits for words');
  await shot(page, `G1-chat${tag}`); await tapCheck(page, `chat${tag}`);
  await t(page, 'chat-smiley').click(); await page.waitForTimeout(200);
  expect(await t(page, 'chat-pane').count() === 1, 'the smiley opens the pane');
  await shot(page, `G2-emoji${tag}`); await tapCheck(page, `chat-emoji${tag}`);
  await t(page, 'chat-group-party').click(); await t(page, 'chat-emoji-1f525').click(); await t(page, 'chat-group-music').click(); await t(page, 'chat-emoji-1f3a4').click();
  expect((await t(page, 'chat-input').inputValue()) === '\u{1F525}\u{1F3A4}', 'a tap on an emoji adds it to what is being typed');
  await t(page, 'chat-tab-reactions').click(); await page.waitForTimeout(150);
  await shot(page, `G3-reactions${tag}`); await tapCheck(page, `chat-reactions${tag}`);
  await t(page, 'chat-reaction-1f525').click();
  expect((await calls(page, 'react')).length === 1, 'a tap on a reaction sends it at once');
  await t(page, 'chat-send').click(); await page.waitForTimeout(200);
  expect((await calls(page, 'send')).at(-1)?.[1] === '\u{1F525}\u{1F3A4}', 'the paper plane sends');
  expect((await t(page, 'chat-input').inputValue()) === '', 'and the box empties');
  await t(page, 'chat-smiley').click(); await page.waitForTimeout(150);
  expect(await t(page, 'chat-pane').count() === 0, 'the smiley closes the pane again');
  await context.close();
}

// ── J: 60 fps on a phone that can hold it ─────────────────────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const { page, context } = await open({ width: w, height: h, phone: { fps60: 'floats' } });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  const tag = `fps ${w}`;
  expect(await t(page, 'kit-fps-30').count() === 1 && await t(page, 'kit-fps-60').count() === 1, `${tag}: a camera that can hold 60 offers the choice`);
  expect(await t(page, 'kit-fps-30').getAttribute('aria-checked') === 'true' || await t(page, 'kit-fps-30').getAttribute('aria-selected') === 'true' || (await t(page, 'kit-fps-note').count()) === 0, `${tag}: 30 is the starting choice`);
  await tapCheck(page, `${tag} choice`);
  await t(page, 'kit-fps-60').click(); await page.waitForTimeout(700);
  const last = (await calls(page, 'CameraSession')).at(-1)?.[1];
  expect(last?.fps === 60, `${tag}: choosing 60 reopens the camera at 60, got ${JSON.stringify(last)}`);
  expect((await t(page, 'kit-fps-note').innerText()).includes('may dip in low light'), `${tag}: it says what 60 costs, and that this camera may dip`);
  await shot(page, `J1-fps60-${w}`); await tapCheck(page, `${tag} on`);
  // The front camera of this phone cannot: no choice is drawn, and it runs at 30.
  await t(page, 'kit-facing-front').click(); await page.waitForTimeout(700);
  expect(await t(page, 'kit-fps-60').count() === 0, `${tag}: a lens that cannot hold 60 shows no choice`);
  await tapCheck(page, `${tag} front`);
  // Back again: the 60 the artist chose is still their choice.
  await t(page, 'kit-facing-back').click(); await page.waitForTimeout(700);
  expect(await t(page, 'kit-fps-note').count() === 1, `${tag}: back on the lens that can, 60 is on again`);
  await context.close();
}
{
  // A phone that cannot hold 60 at all sees nothing new.
  const { page, context } = await open({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  expect(await t(page, 'kit-fps-60').count() === 0 && await t(page, 'kit-fps-30').count() === 0, 'fps: a phone that cannot hold 60 is shown no choice');
  await context.close();
}

// ── K: watching a show, full screen ───────────────────────────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const mk = async (phone) => {
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/BackHandler is not supported on web/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
    await page.addInitScript((p) => { globalThis.__phone = { calls: [], ...p }; }, phone);
    await page.goto(url + '?screen=show'); await page.waitForTimeout(900);
    return { page, context };
  };
  const boxOf = async (page, id) => t(page, id).boundingBox();
  const tag = `show ${w}`;

  // Live, on Loudentify: the picture fills the screen and everything sits over it.
  {
    const { page, context } = await mk({});
    expect(await t(page, 'show-full').count() === 1, `${tag}: a show watched on Loudentify is full screen`);
    const room = await boxOf(page, 'live-room');
    expect(room && Math.round(room.width) === w && Math.round(room.height) === h && room.x === 0 && room.y === 0, `${tag}: the picture is the whole screen, got ${JSON.stringify(room)}`);
    expect((await t(page, 'show-watching').innerText()) === '248 watching', `${tag}: it says how many are watching`);
    for (const id of ['show-leave', 'follow', 'show-vote', 'show-support', 'show-share', 'show-report', 'chat-smiley', 'chat-input', 'chat-send']) expect(await t(page, id).count() === 1, `${tag}: ${id} is there`);
    expect(await t(page, 'show-remind').count() === 0, `${tag}: a live show offers Support, not Remind`);
    expect((await t(page, 'show-chat').innerText()).includes('Turn it up'), `${tag}: the room's messages are over the picture`);
    await shot(page, `K1-show-live-${w}`);
    // Full touch targets, on screen, none on top of another.
    const ids = ['show-leave', 'follow', 'show-vote', 'show-support', 'show-share', 'show-report', 'chat-smiley', 'chat-send'];
    const bs = []; for (const id of ids) { const r = await boxOf(page, id); bs.push({ id, ...r }); if (!r || r.height < 43.5 || r.width < 43.5) problems.push(`${tag}: "${id}" is ${Math.round(r?.width || 0)}x${Math.round(r?.height || 0)}`); if (r && (r.x < 0 || r.x + r.width > w + 0.5 || r.y + r.height > h + 0.5)) problems.push(`${tag}: "${id}" runs off the screen`); }
    for (let i = 0; i < bs.length; i += 1) for (let j = i + 1; j < bs.length; j += 1) { const a = bs[i]; const b = bs[j]; const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x); const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y); if (ox > 1 && oy > 1) problems.push(`${tag}: "${a.id}" overlaps "${b.id}"`); }
    // The messages do not run under the buttons.
    const chat = await boxOf(page, 'show-chat'); const vote = await boxOf(page, 'show-vote');
    expect(chat.x + chat.width <= vote.x, `${tag}: the messages stop before the buttons`);

    // The buttons do what they say.
    await t(page, 'show-vote').click(); await page.waitForTimeout(150);
    expect((await page.locator('body').innerText()).includes('No vote is open right now'), `${tag}: Vote says when nothing is open`);
    await t(page, 'show-support').click(); await page.waitForTimeout(250);
    expect(await t(page, 'send-support').count() === 1, `${tag}: Support opens the support sheet`);
    await context.close();
  }

  // A vote arrives: it opens by itself, can be answered, and put away.
  {
    const { page, context } = await mk({ prompt: { id: 'p1', kind: 'choice', body: 'Which one next?', options: ['The new one', 'An old favourite', 'You choose'] } });
    expect(await t(page, 'vote-card').count() === 1, `${tag}: an open vote shows itself`);
    await shot(page, `K2-show-vote-${w}`);
    const card = await boxOf(page, 'vote-card');
    expect(card.x >= 0 && card.x + card.width <= w + 0.5, `${tag}: the vote fits the screen`);
    for (const id of ['vote-0', 'vote-1', 'vote-2', 'vote-close']) { const r = await boxOf(page, id); if (!r || r.height < 43.5) problems.push(`${tag}: "${id}" is only ${Math.round(r?.height || 0)}px high`); if (r && r.x + r.width > w + 0.5) problems.push(`${tag}: "${id}" runs off the side`); }
    await t(page, 'vote-1').click(); await page.waitForTimeout(200);
    const sent = (await calls(page, 'api')).filter((c) => c[2] === '/api/viewer/vote').at(-1)?.[3];
    expect(sent?.promptId === 'p1' && sent?.choiceIndex === 1, `${tag}: the vote is sent, got ${JSON.stringify(sent)}`);
    await t(page, 'vote-close').click(); await page.waitForTimeout(150);
    expect(await t(page, 'vote-card').count() === 0, `${tag}: the vote can be put away`);
    await t(page, 'show-vote').click(); await page.waitForTimeout(150);
    expect(await t(page, 'vote-card').count() === 1, `${tag}: and brought back with the Vote button`);
    await context.close();
  }

  // Not started yet: it says so, and offers Remind in place of Support.
  {
    const { page, context } = await mk({ show: { derived_state: 'scheduled', actual_started_at: null }, viewers: 0 });
    expect((await t(page, 'show-not-live').innerText()) === 'The show has not started yet', `${tag}: before the show it says so`);
    expect(await t(page, 'show-remind').count() === 1 && await t(page, 'show-support').count() === 0, `${tag}: and offers Remind`);
    expect(await t(page, 'live-room').count() === 0, `${tag}: and is not in the room`);
    await shot(page, `K3-show-soon-${w}`);
    await context.close();
  }

  // On YouTube: the old framed layout, with nothing over the player.
  {
    const { page, context } = await mk({ show: { delivery: 'youtube', youtube_video_id: 'abc' } });
    expect(await t(page, 'show-full').count() === 0 && await t(page, 'youtube-player').count() === 1, `${tag}: a YouTube show keeps the framed layout`);
    const yt = await boxOf(page, 'youtube-player');
    const over = await page.evaluate((r) => { const hits = []; for (const [x, y] of [[r.x + r.width / 2, r.y + r.height / 2], [r.x + 8, r.y + 8], [r.x + r.width - 8, r.y + r.height - 8]]) { const el = document.elementFromPoint(x, y); hits.push(el?.getAttribute('data-testid') || el?.closest('[data-testid]')?.getAttribute('data-testid') || el?.tagName); } return hits; }, yt);
    expect(over.every((x) => x === 'youtube-player'), `${tag}: nothing sits over YouTube's player, got ${over.join(', ')}`);
    await context.close();
  }
}

// ── L: the way back into a show that is on ────────────────────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const mk = async (phone) => {
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/BackHandler is not supported on web/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
    await page.addInitScript((p) => { globalThis.__phone = { calls: [], ...p }; }, phone);
    await page.goto(url + '?screen=profile'); await page.waitForTimeout(900);
    return { page, context };
  };
  const tag = `profile ${w}`;
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const later = new Date(Date.now() + 26 * 3600000).toISOString();

  // A show started five hours ago, booked for thirty minutes, never ended.
  {
    const { page, context } = await mk({ shows: [
      { id: 'next1', title: 'Saturday set', slated_at: later, state: 'scheduled', actual_started_at: null, actual_ended_at: null, cancelled_at: null },
      { id: 'on1', title: 'Sahaa', slated_at: ago(300), duration_minutes: 30, state: 'live', actual_started_at: ago(299), actual_ended_at: null, cancelled_at: null },
      { id: 'old1', title: 'Last week', slated_at: ago(10000), state: 'ended', actual_started_at: ago(9999), actual_ended_at: ago(9950), cancelled_at: null },
    ] });
    expect(await t(page, 'back-to-show').count() === 1, `${tag}: a show that is on has its way back on the profile`);
    const words = await t(page, 'back-to-show').innerText();
    expect(words.includes('Sahaa') && words.includes('LIVE') && words.includes('Back to your show'), `${tag}: it names the show and says it is live, got ${JSON.stringify(words)}`);
    const r = await t(page, 'back-to-show').boundingBox();
    expect(r && r.x >= 0 && r.x + r.width <= w + 0.5 && r.y + r.height <= h + 0.5, `${tag}: it is on the first screen without scrolling, got ${JSON.stringify(r)}`);
    await shot(page, `L1-profile-live-${w}`);
    await t(page, 'back-to-show').click(); await page.waitForTimeout(150);
    const went = (await calls(page, 'push')).at(-1)?.[1];
    expect(went === '/artist/console/on1', `${tag}: it opens that show's console, got ${went}`);
    await context.close();
  }

  // Ended with End show: gone for good.
  {
    const { page, context } = await mk({ shows: [
      { id: 'on1', title: 'Sahaa', slated_at: ago(300), duration_minutes: 30, state: 'ended', actual_started_at: ago(299), actual_ended_at: ago(200), cancelled_at: null },
    ] });
    expect(await t(page, 'back-to-show').count() === 0, `${tag}: a show ended with End show is not offered`);
    await context.close();
  }

  // Booked, not started: no way back, because there is nothing to go back to.
  {
    const { page, context } = await mk({ shows: [{ id: 'next1', title: 'Saturday set', slated_at: later, state: 'scheduled', actual_started_at: null, actual_ended_at: null, cancelled_at: null }] });
    expect(await t(page, 'back-to-show').count() === 0, `${tag}: a show that has not started is not called live`);
    await context.close();
  }
}

// ── M, N, O: the third device test (2 Dec) ────────────────────
async function openScreen(screen, { w = 390, h = 844, phone = {} } = {}) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/BackHandler is not supported on web|ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
  await page.addInitScript((p) => { globalThis.__phone = { available: true, current: true, calls: [], ...p }; }, phone);
  await page.goto(url + `?screen=${screen}`); await page.waitForTimeout(1100);
  return { page, context };
}
const bottomOf = async (loc) => { const r = await loc.boundingBox(); return r ? r.y + r.height : null; };
/** The camera in a place on screen, as the stage marks it (ProgramStage.js). Empty when nothing is on air there. */
const onAir = async (page, place = 0) => { const el = t(page, `on-air-${place}`); return (await el.count()) ? el.first().innerText() : ''; };

// M: the keyboard never covers a typing box.
for (const [w, h] of [[390, 844], [360, 640]]) {
  const kbTop = h - 320;
  // The artist's console: the chat box.
  {
    const { page, context } = await openScreen('console', { w, h, phone: { params: { id: 'show1' } } });
    const tag = `keyboard console ${w}`;
    const box = page.locator('[data-testid="console-chat"] input, [data-testid="console-chat"] textarea').first();
    expect(await box.count() === 1, `${tag}: the console has a chat box`);
    const rest = await bottomOf(t(page, 'console-chat'));
    { const d = await t(page, 'director').boundingBox(); expect(d && d.height >= 43.5, `${tag}: the director button is at least 44 high, got ${Math.round(d?.height)}`); }
    for (const id of ['console-prompt', 'console-vote', 'cuts', 'track']) {
      const r = await t(page, id).boundingBox();
      expect(r && r.x >= 0 && r.x + r.width <= w + 0.5, `${tag}: the ${id} button is on screen (${Math.round(r?.x)}..${Math.round((r?.x || 0) + (r?.width || 0))} of ${w})`);
    }
    await page.evaluate((y) => globalThis.__keyboard(y), kbTop); await page.waitForTimeout(250);
    const up = await bottomOf(t(page, 'console-chat'));
    const input = await bottomOf(box);
    expect(up != null && up <= kbTop + 0.5, `${tag}: the chat block ends above the keyboard (ends ${Math.round(up)}, keyboard starts ${kbTop})`);
    expect(input != null && input <= kbTop + 0.5, `${tag}: the box being typed in is above the keyboard (ends ${Math.round(input)}, keyboard starts ${kbTop})`);
    const top = (await t(page, 'console-chat').boundingBox())?.y;
    expect(top != null && top >= 0, `${tag}: the chat block is not pushed off the top (starts ${Math.round(top)})`);
    await shot(page, `M1-console-keyboard-${w}`);
    await page.evaluate(() => globalThis.__keyboard(null)); await page.waitForTimeout(250);
    const back = await bottomOf(t(page, 'console-chat'));
    expect(Math.abs(back - rest) < 1, `${tag}: it goes back where it was when the keyboard closes (${Math.round(rest)} then ${Math.round(back)})`);

    // A sheet with fields in it: the vote, the tallest one.
    await t(page, 'console-vote').click(); await page.waitForTimeout(250);
    await t(page, 'vote-add-option').click(); await t(page, 'vote-add-option').click(); await page.waitForTimeout(150);
    await page.evaluate((y) => globalThis.__keyboard(y), kbTop); await page.waitForTimeout(250);
    for (const id of ['vote-text', 'vote-option-0']) {
      await t(page, id).scrollIntoViewIfNeeded();
      const b = await bottomOf(t(page, id)); const y = (await t(page, id).boundingBox())?.y;
      expect(b != null && b <= kbTop + 0.5 && y >= 0, `${tag}: the vote sheet's ${id} can be seen above the keyboard (${Math.round(y)}..${Math.round(b)}, keyboard starts ${kbTop})`);
    }
    await t(page, 'vote-send').scrollIntoViewIfNeeded(); await page.waitForTimeout(100);
    const send = await bottomOf(t(page, 'vote-send'));
    expect(send != null && send <= kbTop + 0.5, `${tag}: the vote sheet's send button can be reached above the keyboard (ends ${Math.round(send)}, keyboard starts ${kbTop})`);
    await shot(page, `M2-vote-keyboard-${w}`);
    await context.close();
  }
  // The viewer's show.
  {
    const { page, context } = await openScreen('show', { w, h });
    const tag = `keyboard show ${w}`;
    const box = page.locator('input, textarea').first();
    await page.evaluate((y) => globalThis.__keyboard(y), kbTop); await page.waitForTimeout(250);
    const input = await bottomOf(box);
    expect(input != null && input <= kbTop + 0.5, `${tag}: the viewer's typing box is above the keyboard (ends ${Math.round(input)}, keyboard starts ${kbTop})`);
    expect(await t(page, 'show-support').count() === 0, `${tag}: the side buttons step aside while typing`);
    const leave = await t(page, 'show-leave').boundingBox();
    expect(leave && leave.y >= 0, `${tag}: the top bar stays on screen`);
    await shot(page, `M3-show-keyboard-${w}`);
    await page.evaluate(() => globalThis.__keyboard(null)); await page.waitForTimeout(250);
    expect(await t(page, 'show-support').count() === 1, `${tag}: the side buttons come back`);

    // O: hide and show the comments.
    const tag2 = `hide chat ${w}`;
    expect((await t(page, 'show-chat').innerText()).includes('Ama'), `${tag2}: comments are showing to begin with`);
    await tapCheck(page, `${tag2} (showing)`);
    await t(page, 'show-chat-toggle').click(); await page.waitForTimeout(150);
    expect((await t(page, 'show-chat').innerText()).trim() === '', `${tag2}: Hide chat takes the comments away`);
    expect(await page.locator('input, textarea').count() === 0, `${tag2}: and the typing box with them`);
    expect((await t(page, 'show-chat-toggle').innerText()).includes('Show chat'), `${tag2}: the button now offers to bring them back`);
    expect(await t(page, 'show-support').count() === 1, `${tag2}: Support is still there`);
    await shot(page, `O1-chat-hidden-${w}`);
    await t(page, 'show-chat-toggle').click(); await page.waitForTimeout(150);
    expect((await t(page, 'show-chat').innerText()).includes('Ama') && await page.locator('input, textarea').count() === 1, `${tag2}: Show chat brings both back`);
    await context.close();
  }
}

// N: Discover keeps up.
{
  const card = (id, extra = {}, kind = 'soon') => ({ kind, show: { id, title: `Show ${id}`, derived_state: kind === 'live' ? 'live' : 'waiting', delivery: 'loudentify-live', performance_mode: 'solo', room_name: `show-${id}`, cover_url: null, genre: 'Afrobeats', artist: { display_name: 'Korey', username: 'korey' }, ...extra } });
  const { page, context } = await openScreen('discover', { phone: { feed: [card('one')] } });
  const feedCalls = async () => (await calls(page, 'api')).filter((c) => c[2] === '/api/viewer/feed').length;
  expect(await page.getByText('Show one').count() >= 1, 'discover: the feed shows');
  expect(await t(page, 'show-cover').count() === 0, 'discover: a show with no cover draws none');
  const first = await feedCalls();
  // A show is booked, with a cover, while Discover is open. Nothing restarts the app.
  await page.evaluate((c) => { globalThis.__phone.feed = [c, ...globalThis.__phone.feed]; }, card('week1', { title: 'Week 1', cover_url: 'https://x.test/cover.jpg' }));
  await page.waitForTimeout(4300);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(600);
  expect(await feedCalls() > first, 'discover: coming back to the app asks for the feed again');
  expect(await page.getByText('Week 1').count() >= 1, 'discover: the show booked while Discover was open is now on it');
  expect(await page.getByText('Show one').count() >= 1, 'discover: the card that was being watched is still there');
  await page.mouse.wheel(0, -2000); await page.waitForTimeout(400);
  await shot(page, 'N1-discover-new-show');
  expect(await t(page, 'show-cover').count() >= 1, 'discover: and its cover is drawn');
  // The same ask twice in a row is one ask.
  const mid = await feedCalls();
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300);
  expect(await feedCalls() === mid, 'discover: asks made together count as one');
  // A reload that fails leaves the feed alone.
  await page.evaluate(() => { globalThis.__phone.feedFails = true; });
  await page.waitForTimeout(4300);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(500);
  expect(await page.getByText('Week 1').count() >= 1 && await page.getByText('We could not load Discover').count() === 0, 'discover: a reload that fails leaves what is on screen alone');
  await context.close();

  // A live show with a cover: the cover holds the screen until there is a picture.
  const live = await openScreen('discover', { phone: { feed: [card('live1', { title: 'On now', cover_url: 'https://x.test/cover.jpg' }, 'live')], remotes: [] } });
  expect(await t(live.page, 'show-cover').count() === 1, 'discover live: the cover is up while the live show has no picture');
  await shot(live.page, 'N2-discover-live-cover');
  await live.context.close();
  const pic = await openScreen('discover', { phone: { feed: [card('live1', { title: 'On now', cover_url: 'https://x.test/cover.jpg' }, 'live')], remotes: ['contestant-a-x1'] } });
  await pic.page.waitForTimeout(600);
  expect(await t(pic.page, 'show-cover').count() === 0, 'discover live: the cover gives way once the show has a picture');
  expect(await t(pic.page, 'live-room').count() === 1, 'discover live: and the show is playing');
  await pic.context.close();
  // Discover behind another screen plays nothing.
  const away = await openScreen('discover', { phone: { unfocused: true, feed: [card('live1', {}, 'live')], remotes: ['contestant-a-x1'] } });
  expect(await t(away.page, 'live-room').count() === 0, 'discover behind another screen: no show is joined or playing');
  await away.context.close();
}

// ── P: cutting from the console goes through the programme ────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const { page, context } = await openScreen('console', { w, h, phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'] } });
  const tag = `cuts ${w}`;
  const programCalls = async () => (await calls(page, 'api')).filter((c) => c[1] === 'POST' && /\/program$/.test(c[2])).map((c) => c[3]);
  const ticks = async () => (await calls(page, 'api')).filter((c) => /\/tick$/.test(c[2])).map((c) => c[3]);
  expect((await onAir(page)).includes('camfeed-a-wide-me'), `${tag}: the show opens on the main camera`);
  const t0 = await ticks();
  expect(t0.length >= 1 && t0.every((b) => b.v === 2 && b.cut === undefined), `${tag}: the heartbeat does not say which camera is on air, got ${JSON.stringify(t0[0])}`);

  // The server's list knew of no close camera; the room has one. It can be cut to.
  await t(page, 'cuts').click(); await page.waitForTimeout(250);
  const label = (id) => t(page, id).getAttribute('aria-label');
  const sized = async (ids, where) => { for (const id of ids) { const r = await t(page, id).boundingBox(); expect(r && r.height >= 43.5 && r.x >= 0 && r.x + r.width <= w + 0.5 && r.y >= 0 && r.y + r.height <= h + 0.5, `${tag}: ${where} "${id}" is at least 44 high and on screen, got ${JSON.stringify(r)}`); } };
  expect(!/unavailable/.test(await label('cut-close')), `${tag}: a camera that joined after the console opened is offered`);
  expect(/unavailable/.test(await label('cut-side')), `${tag}: a camera that is not there is not`);
  await sized(['cut-main', 'cut-close', 'cut-side', 'cut-broll'], 'the cuts sheet');
  await shot(page, `P1-cuts-sheet-${w}`);
  await t(page, 'cut-close').click(); await page.waitForTimeout(300);
  const sent = await programCalls();
  expect(sent.length === 1 && sent[0].take === 'close' && sent[0].by === 'artist', `${tag}: the cut is asked of the server, got ${JSON.stringify(sent)}`);
  expect((await onAir(page)).includes('camfeed-a-close-x1'), `${tag}: and the close camera is on screen`);
  expect((await page.locator('body').innerText()).includes('Director: Manual'), `${tag}: a cut by hand is Manual`);

  // A camera that is not there: refused, said why, nothing sent, picture unmoved.
  await t(page, 'cut-side').click({ force: true }); await page.waitForTimeout(200);
  expect((await programCalls()).length === 1, `${tag}: a cut to a camera that is not there is not sent`);
  expect((await onAir(page)).includes('camfeed-a-close-x1'), `${tag}: and the picture stays`);

  // Somebody else cuts (a laptop, a second person): the room says so and this screen follows.
  await page.evaluate(() => { const r = globalThis.__room; r.metadata = JSON.stringify({ cut: 'main', mode: 'manual', seq: 9, cutSeq: 9, at: Date.now() }); r._emit('roomMetadataChanged'); });
  await page.waitForTimeout(250);
  expect((await onAir(page)).includes('camfeed-a-wide-me'), `${tag}: a cut made on another device shows here`);
  expect((await programCalls()).length === 1, `${tag}: following someone else's cut sends nothing back`);

  // Back to Auto.
  await page.getByText('Back to Auto').click(); await page.waitForTimeout(300);
  const after = await programCalls();
  expect(after.length === 2 && after[1].mode === 'auto' && after[1].take === undefined, `${tag}: Back to Auto asks for Auto and does not move the picture, got ${JSON.stringify(after[1])}`);
  expect((await page.locator('body').innerText()).includes('Director: Auto'), `${tag}: and the button says Auto`);

  // A look for one camera.
  await t(page, 'cuts').click(); await page.waitForTimeout(200);
  await page.getByText('Change the look').click(); await page.waitForTimeout(250);
  expect(/not connected/.test(await label('look-camera-side')), `${tag}: a look cannot be chosen for a camera that is not there`);
  await sized(['look-camera-all', 'look-camera-main', 'look-camera-close', 'look-camera-side', 'look-none', 'look-stage_warm'], 'the look sheet');
  await t(page, 'look-camera-close').click(); await page.waitForTimeout(100);
  await t(page, 'look-mono').click(); await page.waitForTimeout(300);
  const looked = (await programCalls()).at(-1);
  expect(looked?.look?.camera === 'close' && looked?.look?.lut === 'mono', `${tag}: the look is asked for that camera, got ${JSON.stringify(looked)}`);
  expect(/chosen/.test(await label('look-mono')), `${tag}: and the sheet shows it chosen`);
  await t(page, 'look-camera-all').click(); await page.waitForTimeout(100);
  expect(!/chosen/.test(await label('look-mono')) && /chosen/.test(await label('look-none')), `${tag}: every camera still has the show's own look`);
  await shot(page, `P2-look-sheet-${w}`);
  await context.close();

  // The server says no: the picture goes back and the artist is told.
  const bad = await openScreen('console', { w, h, phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'], programFails: true } });
  await t(bad.page, 'cuts').click(); await bad.page.waitForTimeout(200);
  await t(bad.page, 'cut-close').click(); await bad.page.waitForTimeout(400);
  expect((await onAir(bad.page)).includes('camfeed-a-wide-me'), `${tag}: a cut the server refused is put back`);
  expect(await t(bad.page, 'cut-refused').count() === 1, `${tag}: and the artist is told it did not take`);
  await bad.context.close();
}

// ── P2: Perform, and End performance, on the phone (20 Dec) ──────
// Korey: "let us have an active perform button ... when the performance
// ends the artist can tap end performance ... This is different from
// end show." And the choice of saved cuts, the director, or by hand.
for (const [w, h] of [[390, 844], [360, 640]]) {
  const { page, context } = await openScreen('console', { w, h, phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'] } });
  const tag = `perform ${w}`;
  const programCalls = async () => (await calls(page, 'api')).filter((c) => c[1] === 'POST' && /\/program$/.test(c[2])).map((c) => c[3]);
  const boxOf = async (id) => t(page, id).boundingBox();
  const onScreen = (r) => r && r.height >= 43.5 && r.x >= 0 && r.x + r.width <= w + 0.5 && r.y >= 0 && r.y + r.height <= h + 0.5;
  const clear = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  expect(await t(page, 'perform-go').count() === 1, `${tag}: a live solo show has a Perform button`);
  const go = await boxOf('perform-go');
  expect(onScreen(go), `${tag}: Perform is at least 44 high and on screen, got ${JSON.stringify(go)}`);
  for (const other of ['director', 'open-controller', 'console-chat', 'cuts', 'end-show']) expect(clear(go, await boxOf(other)), `${tag}: Perform does not sit on "${other}"`);
  { const label = await page.getByText('ON AIR').first().boundingBox(); expect(clear(go, label), `${tag}: Perform does not cover the on-air label, got ${JSON.stringify(go)} and ${JSON.stringify(label)}`); }
  await shot(page, `P2-perform-${w}`);
  await t(page, 'perform-go').click(); await page.waitForTimeout(250);
  for (const id of ['perform-cue', 'perform-auto', 'perform-manual', 'perform-cancel']) expect(onScreen(await boxOf(id)), `${tag}: "${id}" is at least 44 high and on screen, got ${JSON.stringify(await boxOf(id))}`);
  expect(/Load a track with saved cuts first/.test(await t(page, 'perform-cue').innerText()) && await t(page, 'perform-cue').getAttribute('aria-disabled') === 'true', `${tag}: saved cuts cannot be chosen with no track loaded, and it says why`);
  await shot(page, `P2-perform-ask-${w}`);
  await t(page, 'perform-cancel').click(); await page.waitForTimeout(200);
  expect((await programCalls()).length === 0 && await t(page, 'perform-go').count() === 1, `${tag}: Not yet starts nothing`);
  await t(page, 'perform-go').click(); await page.waitForTimeout(200);
  await t(page, 'perform-auto').click(); await page.waitForTimeout(400);
  let sent = await programCalls();
  expect(sent.length === 1 && sent[0].perform === 'start' && sent[0].direction === 'auto' && sent[0].by === 'artist', `${tag}: Perform, then Auto director, is asked of the server, got ${JSON.stringify(sent)}`);
  expect((await t(page, 'perform-status').innerText()).includes('PERFORMANCE 1') && (await page.locator('body').innerText()).includes('Director: Auto'), `${tag}: the phone says performance 1 is on, with the director`);
  const endBox = await boxOf('perform-end');
  expect(onScreen(endBox), `${tag}: End performance is at least 44 high and on screen, got ${JSON.stringify(endBox)}`);
  for (const other of ['director', 'open-controller', 'console-chat', 'cuts', 'end-show']) expect(clear(await boxOf('perform-bar'), await boxOf(other)), `${tag}: the performance bar does not sit on "${other}"`);
  { const label = await page.getByText('ON AIR').first().boundingBox(); const bar = await boxOf('perform-bar'); expect(clear(bar, label), `${tag}: the performance bar does not cover the on-air label, got ${JSON.stringify(bar)} and ${JSON.stringify(label)}`); }
  expect((await t(page, 'perform-status').innerText()).replace(/\s+/g, ' ').includes('PERFORMANCE 1 0:0'), `${tag}: with its clock`);
  await shot(page, `P2-performing-${w}`);
  // Somebody else ends it (the laptop): the room says so, and this phone follows without sending anything.
  await t(page, 'perform-end').click(); await page.waitForTimeout(400);
  sent = await programCalls();
  expect(sent.length === 2 && sent[1].perform === 'end', `${tag}: End performance is asked of the server, got ${JSON.stringify(sent[1])}`);
  expect(await t(page, 'perform-go').count() === 1 && await t(page, 'end-show').count() === 1, `${tag}: the show is still on, and Perform is offered again`);
  await page.evaluate(() => { const r = globalThis.__room; r.metadata = JSON.stringify({ cut: 'main', mode: 'manual', seq: 40, cutSeq: 3, at: Date.now(), perf: { on: true, n: 2, since: Date.now() - 5000, until: 0, direction: 'manual' } }); r._emit('roomMetadataChanged'); });
  await page.waitForTimeout(300);
  expect((await t(page, 'perform-status').innerText()).includes('PERFORMANCE 2') && (await programCalls()).length === 2, `${tag}: a performance started on another device shows here, and nothing is sent back`);
  await context.close();
}

// ── Q: the stage on a phone: no black frame, looks, and the way back ──
{
  // The artist's console. Two cameras, both drawing, the one on air on top.
  const { page, context } = await openScreen('console', { phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'], lateCameras: { 'camfeed-a-close-x1': 2300 } } });
  const tag = 'stage';
  expect(await t(page, 'camera-camfeed-a-wide-me').count() === 1 && await t(page, 'camera-camfeed-a-close-x1').count() === 1, `${tag}: every camera in the show has its own view, on air or not`);
  expect((await onAir(page)).includes('camfeed-a-wide-me'), `${tag}: the main camera is on air`);
  // Cut to a camera that has not drawn a frame yet (its first frame comes 2.3 s after it joins).
  await t(page, 'cuts').click(); await page.waitForTimeout(200);
  await t(page, 'cut-close').click(); await page.waitForTimeout(250);
  expect((await onAir(page)).includes('camfeed-a-wide-me'), `${tag}: a camera with no picture yet is not put on air; the one on air stays, got "${await onAir(page)}"`);
  await page.waitForTimeout(1300);
  expect((await onAir(page)).includes('camfeed-a-close-x1'), `${tag}: it goes on air once it has a picture, got "${await onAir(page)}"`);
  // Now both have drawn: a cut is immediate, both ways.
  await t(page, 'cut-main').click(); await page.waitForTimeout(120);
  expect((await onAir(page)).includes('camfeed-a-wide-me'), `${tag}: a cut to a camera that is already drawing is immediate`);
  await t(page, 'cut-close').click(); await page.waitForTimeout(120);
  expect((await onAir(page)).includes('camfeed-a-close-x1'), `${tag}: and back`);
  expect(await t(page, 'camera-camfeed-a-wide-me').count() === 1, `${tag}: the camera that went off air is still there, still drawing`);
  // A look on the close camera is drawn by its own view, on air or not.
  await page.getByText('Change the look').click(); await page.waitForTimeout(200);
  await t(page, 'look-camera-close').click(); await t(page, 'look-mono').scrollIntoViewIfNeeded(); await t(page, 'look-mono').click(); await page.waitForTimeout(300);
  expect((await onAir(page)).includes('look@1'), `${tag}: the camera on air is drawn with its look, got "${await onAir(page)}"`);
  expect(!(await t(page, 'camera-camfeed-a-wide-me').innerText()).includes('look@'), `${tag}: and the other camera, which has none, is not`);
  await shot(page, 'Q1-stage-look');
  await context.close();

  // A camera whose view never draws: the wait runs out and the cut is made anyway.
  const never = await openScreen('console', { phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'], neverDraws: ['camfeed-a-close-x1'] } });
  await t(never.page, 'cuts').click(); await never.page.waitForTimeout(200);
  await t(never.page, 'cut-close').click(); await never.page.waitForTimeout(600);
  expect((await onAir(never.page)).includes('camfeed-a-wide-me'), 'stage: still holding at 600 ms');
  await never.page.waitForTimeout(1300);
  expect((await onAir(never.page)).includes('camfeed-a-close-x1'), `stage: the hold is never longer than a second and a half, got "${await onAir(never.page)}"`);
  await never.context.close();

  // An app without its own video view (installed before 2 Dec, or an iPhone): LiveKit's view, as before.
  const old = await openScreen('console', { phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'], ownVideoView: false } });
  expect((await old.page.locator('body').innerText()).includes('VIDEO camfeed-a-wide-me'), 'stage, older app: the main camera shows through LiveKit\'s view');
  expect(!(await old.page.locator('body').innerText()).includes('VIDEO camfeed-a-close-x1'), 'stage, older app: only the camera on air is drawn');
  await t(old.page, 'cuts').click(); await old.page.waitForTimeout(200);
  await t(old.page, 'cut-close').click(); await old.page.waitForTimeout(300);
  expect((await old.page.locator('body').innerText()).includes('VIDEO camfeed-a-close-x1'), 'stage, older app: and a cut still changes it');
  await old.context.close();

  // ── The viewer's screen ──
  // Korey, 2 Dec: "the viewer should only receive the final product,
  // not all 3 cameras at once."
  const note = (o) => JSON.stringify({ cut: 'main', mode: 'manual', seq: 1, cutSeq: 1, at: 1, ...o });
  const rooms = (page) => page.evaluate(() => (globalThis.__rooms || []).map((r) => ({ name: r.name, open: r.open, taking: r.taking() })));
  const views = (page) => page.locator('[data-testid^="camera-"]').count();
  const STAGE3 = ['contestant-a-1', 'camfeed-a-close-2', 'camfeed-a-side-3'];

  // With the final product there: the audience room, one picture, nothing put on it here.
  const fp = await openScreen('show', { phone: { remotes: STAGE3, roomNote: note({ looks: { main: { lut: 'mono', strength: 1 } } }), feedMode: 'program' } });
  await fp.page.waitForTimeout(600);
  expect((await onAir(fp.page)).includes('program-show-abc'), `viewer: the final product is on screen, got "${await onAir(fp.page)}"`);
  expect(!(await onAir(fp.page)).includes('look@'), `viewer: with no look put on it by the phone (the looks are already in it), got "${await onAir(fp.page)}"`);
  expect(await views(fp.page) === 1, `viewer: one picture is drawn, got ${await views(fp.page)}`);
  let rs = await rooms(fp.page);
  expect(rs.length === 1 && rs[0].name === 'show-abc-audience' && JSON.stringify(rs[0].taking) === JSON.stringify(['program-show-abc']), `viewer: the phone is in the audience room and is sent one stream, got ${JSON.stringify(rs)}`);
  expect(!(await fp.page.locator('body').innerText()).includes('Waiting for the artist'), 'viewer: and nothing is written over it');
  await shot(fp.page, 'Q2-viewer-final-product');
  await fp.context.close();

  // Without it: the camera on air, one at a time, from the show's own room.
  const v = await openScreen('show', { phone: { remotes: STAGE3, roomNote: note({}) } });
  await v.page.waitForTimeout(500);
  expect((await onAir(v.page)).includes('contestant-a-1'), `viewer, no final product: the main camera is on air, got "${await onAir(v.page)}"`);
  rs = await rooms(v.page);
  expect(rs.length === 1 && rs[0].name === 'show-abc' && JSON.stringify(rs[0].taking) === JSON.stringify(['contestant-a-1']), `viewer, no final product: the phone is sent one camera of the three, got ${JSON.stringify(rs)}`);
  expect(await views(v.page) === 1, 'viewer, no final product: and draws one');
  await v.page.evaluate((n) => globalThis.__viewerRoom.set({ note: n }), note({ cut: 'close', seq: 2, cutSeq: 2, looks: { close: { lut: 'mono', strength: 0.6 } } }));
  await v.page.waitForTimeout(500);
  expect((await onAir(v.page)).includes('camfeed-a-close-2') && (await onAir(v.page)).includes('look@0.6'), `viewer, no final product: a cut and a look made by the artist show here, got "${await onAir(v.page)}"`);
  rs = await rooms(v.page);
  expect(JSON.stringify(rs[0].taking) === JSON.stringify(['camfeed-a-close-2']), `viewer, no final product: the camera cut away from is let go, got ${JSON.stringify(rs[0].taking)}`);
  // A crossfade: it runs and ends on the camera asked for.
  await v.page.evaluate((n) => globalThis.__viewerRoom.set({ note: n }), note({ cut: 'main', seq: 3, cutSeq: 3, transition: { type: 'fade', durationMs: 300 } }));
  await v.page.waitForTimeout(900);
  expect((await onAir(v.page)).includes('contestant-a-1'), `viewer, no final product: a crossfade ends on the camera asked for, got "${await onAir(v.page)}"`);
  expect(await v.page.evaluate(() => { const e = document.querySelector('[data-testid="on-air-0"]'); return e ? Number(getComputedStyle(e).opacity) : 0; }) === 1, 'viewer, no final product: and the picture is fully there when it is done');
  rs = await rooms(v.page);
  expect(JSON.stringify(rs[0].taking) === JSON.stringify(['contestant-a-1']), `viewer, no final product: and the camera faded from is let go, got ${JSON.stringify(rs[0].taking)}`);
  { const most = await v.page.evaluate(() => { let live = new Set(); let top = 0; for (const [id, want] of globalThis.__viewerRoom.asked) { if (want) live.add(id); else live.delete(id); top = Math.max(top, live.size); } return top; }); expect(most <= 2, `viewer, no final product: never asked for more than two pictures at once, got ${most}`); }
  // The camera on air leaves: back to the main camera.
  await v.page.evaluate((n) => globalThis.__viewerRoom.set({ note: n }), note({ cut: 'close', seq: 4, cutSeq: 4 }));
  await v.page.waitForTimeout(400);
  await v.page.evaluate(() => globalThis.__viewerRoom.set({ remotes: ['contestant-a-1', 'camfeed-a-side-3'] }));
  await v.page.waitForTimeout(500);
  expect((await onAir(v.page)).includes('contestant-a-1'), `viewer, no final product: a camera that leaves while on air gives way to the main camera, got "${await onAir(v.page)}"`);
  // The final product arrives (a show starting): the phone moves to it by itself and leaves the cameras' room.
  await v.page.evaluate(() => { globalThis.__phone.feedLater = true; });
  await v.page.waitForTimeout(5800);
  expect((await onAir(v.page)).includes('program-show-abc'), `viewer: when the final product arrives the phone moves to it, got "${await onAir(v.page)}"`);
  rs = await rooms(v.page);
  expect(rs.length === 2 && rs[0].name === 'show-abc' && rs[0].open === false && rs[1].name === 'show-abc-audience' && rs[1].open && rs[1].taking.length === 1, `viewer: and leaves the room the cameras are in, got ${JSON.stringify(rs)}`);
  expect(await views(v.page) === 1, 'viewer: one picture drawn afterwards');
  await shot(v.page, 'Q2-viewer-stage');
  await v.context.close();
}

// ── R: the controller, beside the performer screen ────────────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const { page, context } = await openScreen('console', { w, h, phone: { params: { id: 'show1' }, rig: {}, remotes: ['camfeed-a-close-x1'] } });
  const tag = `controller ${w}`;
  const programCalls = async () => (await calls(page, 'api')).filter((c) => c[1] === 'POST' && /\/program$/.test(c[2])).map((c) => c[3]);
  const text = (id) => t(page, id).innerText();
  expect(await t(page, 'controller-page').count() === 0, `${tag}: the console opens on the performer screen`);
  { const r = await t(page, 'open-controller').boundingBox(); expect(r && r.height >= 43.5 && r.width >= 43.5 && r.x >= 0, `${tag}: the way to the controller is big enough to press, got ${JSON.stringify(r)}`); }
  await t(page, 'open-controller').click(); await page.waitForTimeout(700);
  expect(await t(page, 'controller-page').count() === 1, `${tag}: the controller opens`);
  { const r = await t(page, 'controller-page').boundingBox(); expect(r && Math.abs(r.x) < 2 && Math.abs(r.width - w) < 2, `${tag}: and is the page in front, got ${JSON.stringify(r)}`); }
  expect(await t(page, 'stage').count() === 0, `${tag}: the performer screen is not drawing its cameras behind it`);

  // The three things on one page.
  expect((await text('control-program')).includes('camfeed-a-wide-me'), `${tag}: VIEWERS SEE shows what is on air, got "${await text('control-program')}"`);
  expect((await text('control-on-air')).includes('MAIN'), `${tag}: and says which camera that is`);
  expect(await t(page, 'control-feed-main').count() === 1 && await t(page, 'control-feed-close').count() === 1, `${tag}: every camera that is sending is in the list`);
  expect(await t(page, 'control-feed-side').count() === 0, `${tag}: and one that is not is not`);
  expect((await text('control-preview')).includes('camfeed-a-wide-me'), `${tag}: the preview starts on the camera on air`);
  for (const id of ['control-program', 'control-preview']) { const r = await t(page, id).boundingBox(); expect(r && r.x >= 0 && r.x + r.width <= w + 0.5 && r.y >= 0 && r.y + r.height <= h + 0.5, `${tag}: ${id} is on the first screen, got ${JSON.stringify(r)}`); }
  for (const id of ['control-take', 'control-use-look', 'control-director', 'control-done']) { const r = await t(page, id).boundingBox(); expect(r && r.height >= 43.5 && r.x >= 0 && r.x + r.width <= w + 0.5, `${tag}: ${id} is at least 44 high and on screen, got ${JSON.stringify(r)}`); }
  await shot(page, `R1-controller-${w}`);

  // Pick the close camera: it is in the preview and nothing is on air yet.
  await t(page, 'control-feed-close').click(); await page.waitForTimeout(200);
  expect((await text('control-preview')).includes('camfeed-a-close-x1'), `${tag}: a tapped camera goes to the preview`);
  expect((await text('control-program')).includes('camfeed-a-wide-me') && (await programCalls()).length === 0, `${tag}: and nothing has changed on air`);
  // Try a look on it. Only the preview wears it.
  await t(page, 'control-look-mono').scrollIntoViewIfNeeded(); await t(page, 'control-look-mono').click(); await page.waitForTimeout(200);
  expect((await text('control-preview')).includes('look@1'), `${tag}: the look being tried is drawn in the preview, got "${await text('control-preview')}"`);
  expect(!(await t(page, 'control-feed-close').innerText()).includes('look@') && (await programCalls()).length === 0, `${tag}: and is not published`);
  expect((await text('control-preview-line')).includes('not on air yet'), `${tag}: the page says it is not on air yet`);
  await t(page, 'control-strength-0.5').click(); await page.waitForTimeout(150);
  expect((await text('control-preview')).includes('look@0.5'), `${tag}: its strength can be tried too`);
  await shot(page, `R2-controller-preview-${w}`);
  // Use this look: published on that camera, without cutting.
  await t(page, 'control-use-look').scrollIntoViewIfNeeded(); await t(page, 'control-use-look').click(); await page.waitForTimeout(300);
  let sent = await programCalls();
  expect(sent.length === 1 && sent[0].look?.camera === 'close' && sent[0].look?.lut === 'mono' && sent[0].look?.strength === 0.5 && sent[0].take === undefined, `${tag}: Use this look publishes the look and does not cut, got ${JSON.stringify(sent)}`);
  expect((await t(page, 'control-feed-close').innerText()).includes('look@0.5'), `${tag}: the camera in the list now wears it`);
  expect((await text('control-program')).includes('camfeed-a-wide-me'), `${tag}: and the main camera is still on air`);
  // Take: the previewed camera goes on air.
  await t(page, 'control-take').click(); await page.waitForTimeout(350);
  sent = await programCalls();
  expect(sent.length === 2 && sent[1].take === 'close' && sent[1].look === undefined, `${tag}: Take puts the previewed camera on air, got ${JSON.stringify(sent[1])}`);
  expect((await text('control-on-air')).includes('CLOSE'), `${tag}: and the page says so`);
  expect((await text('control-director')).includes('Manual'), `${tag}: a take by hand is Manual`);
  // A transition for the next cuts.
  await t(page, 'control-transition-fade').scrollIntoViewIfNeeded(); await t(page, 'control-transition-fade').click(); await page.waitForTimeout(250);
  sent = await programCalls();
  expect(sent.at(-1).transition?.type === 'fade', `${tag}: a transition is chosen for the show, got ${JSON.stringify(sent.at(-1))}`);
  expect(/chosen/.test(await t(page, 'control-transition-fade').getAttribute('aria-label')), `${tag}: and shown as chosen`);
  // Take with a look tried and not yet published: both go in one change.
  await t(page, 'control-feed-main').scrollIntoViewIfNeeded(); await t(page, 'control-feed-main').click(); await page.waitForTimeout(150);
  await t(page, 'control-look-punch').scrollIntoViewIfNeeded(); await t(page, 'control-look-punch').click(); await page.waitForTimeout(150);
  await t(page, 'control-take').scrollIntoViewIfNeeded(); await t(page, 'control-take').click(); await page.waitForTimeout(350);
  sent = await programCalls();
  expect(sent.at(-1).take === 'main' && sent.at(-1).look?.camera === 'main' && sent.at(-1).look?.lut === 'punch', `${tag}: Take with a look tried sends both at once, got ${JSON.stringify(sent.at(-1))}`);
  // Back to the performer screen, which shows what the controller did.
  await t(page, 'control-done').scrollIntoViewIfNeeded(); await t(page, 'control-done').click(); await page.waitForTimeout(700);
  expect(await t(page, 'controller-page').count() === 0 && await t(page, 'stage').count() === 1, `${tag}: Perform goes back to the performer screen`);
  expect((await onAir(page)).includes('camfeed-a-wide-me') && (await onAir(page)).includes('look@1'), `${tag}: which shows the camera and the look the controller chose, got "${await onAir(page)}"`);
  await context.close();
}

// ── H: a cover on the booking form ────────────────────────────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/BackHandler is not supported on web/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
  await page.addInitScript(() => { globalThis.__phone = { calls: [] }; });
  await page.goto(url + '?screen=schedule'); await page.waitForTimeout(900);
  const tag = `cover ${w}`;
  expect(await t(page, 'cover-add').count() === 1, `${tag}: the booking form has an Add a cover button`);
  await t(page, 'cover-add').scrollIntoViewIfNeeded();
  expect((await t(page, 'cover-add').innerText()).includes('up to 50 MB'), `${tag}: it says the limit`);
  await shot(page, `H1-cover-empty-${w}`);

  // Too big: said at once, in words, and nothing is sent.
  await page.evaluate(() => { globalThis.__phone.pick = { uri: 'file:///long.mp4', name: 'long.mp4', size: 73 * 1024 * 1024, mimeType: 'video/mp4' }; });
  await t(page, 'cover-add').click(); await page.waitForTimeout(250);
  expect((await page.locator('body').innerText()).includes('That file is 73 MB. A cover can be up to 50 MB.'), `${tag}: an over-size file is refused in a sentence`);
  expect((await calls(page, 'upload')).length === 0, `${tag}: and it was not uploaded`);

  // The wrong kind of file.
  await page.evaluate(() => { globalThis.__phone.pick = { uri: 'file:///song.mp3', name: 'song.mp3', size: 1024, mimeType: 'audio/mpeg' }; });
  await t(page, 'cover-add').click(); await page.waitForTimeout(250);
  expect((await page.locator('body').innerText()).includes('A cover is a picture'), `${tag}: a sound file is refused in a sentence`);

  // A video: it goes up, then plays round, silent, with a speaker button.
  await page.evaluate(() => { globalThis.__phone.pick = undefined; });
  await t(page, 'cover-add').click(); await page.waitForTimeout(60);
  expect((await t(page, 'cover-add').innerText()).includes('Uploading'), `${tag}: it says it is uploading`);
  await page.waitForTimeout(500);
  expect(await t(page, 'show-cover').count() === 1, `${tag}: the cover is shown once uploaded`);
  expect(await t(page, 'video-view').count() === 1, `${tag}: as a video`);
  const player = await page.evaluate(() => { const p = globalThis.__players.at(-1); return { loop: p.loop, muted: p.muted, playing: p.playing }; });
  expect(player.loop === true && player.muted === true && player.playing === true, `${tag}: looping, silent and playing, got ${JSON.stringify(player)}`);
  await t(page, 'cover-sound').scrollIntoViewIfNeeded();
  await shot(page, `H2-cover-video-${w}`);
  // The cover's own buttons: a full touch target each, on screen, not on top of each other.
  // (The form's older chips are drawn 36 high and reach 44 with hitSlop, which a browser cannot see.)
  const mine = [];
  for (const id of ['cover-sound', 'cover-change', 'cover-remove']) { const r = await t(page, id).boundingBox(); mine.push({ id, ...r }); if (!r || r.height < 43.5) problems.push(`${tag}: "${id}" is only ${Math.round(r?.height || 0)}px high`); if (r && (r.x < 0 || r.x + r.width > w)) problems.push(`${tag}: "${id}" runs off the side`); }
  for (let i = 0; i < mine.length; i += 1) for (let j = i + 1; j < mine.length; j += 1) { const a = mine[i]; const b = mine[j]; const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x); const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y); if (ox > 1 && oy > 1) problems.push(`${tag}: "${a.id}" overlaps "${b.id}"`); }
  expect(await t(page, 'cover-sound').getAttribute('aria-label') === 'Turn the sound on', `${tag}: the speaker offers sound`);
  await t(page, 'cover-sound').click(); await page.waitForTimeout(150);
  expect(await page.evaluate(() => globalThis.__players.at(-1).muted) === false, `${tag}: pressing it turns the sound on`);
  expect(await t(page, 'cover-sound').getAttribute('aria-label') === 'Turn the sound off', `${tag}: and the button now offers to turn it off`);
  await t(page, 'cover-sound').click(); await page.waitForTimeout(150);
  expect(await page.evaluate(() => globalThis.__players.at(-1).muted) === true, `${tag}: pressing again mutes it`);

  // Remove puts the button back.
  await t(page, 'cover-remove').click(); await page.waitForTimeout(150);
  expect(await t(page, 'cover-add').count() === 1 && await t(page, 'show-cover').count() === 0, `${tag}: Remove takes the cover off`);

  // A failed upload says why and leaves the button.
  await page.evaluate(() => { globalThis.__phone.uploadFails = true; });
  await t(page, 'cover-add').click(); await page.waitForTimeout(500);
  expect((await page.locator('body').innerText()).includes('The connection dropped while uploading'), `${tag}: a failed upload says why`);
  expect(await t(page, 'cover-add').count() === 1, `${tag}: and can be tried again`);
  await context.close();
}

// ── I: cue the cuts ───────────────────────────────────────────
for (const [w, h] of [[390, 844], [360, 640]]) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/BackHandler is not supported on web/.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 400)}`));
  await page.addInitScript(() => { globalThis.__phone = { available: true, current: true, track: null, playing: false, pos: 0, calls: [] }; });
  await page.goto(url + '?screen=cues'); await page.waitForTimeout(700);
  const tag = `cues ${w}`;
  const HASH = 'ab'.repeat(32);

  // No track cued: it says so and offers the library.
  expect(await t(page, 'cues-no-track').count() === 1, `${tag}: with no track it says to choose one first`);
  await shot(page, `I0-cues-no-track-${w}`);

  // A track with a sheet already saved on the website, including a clip cue the phone does not edit.
  await page.evaluate((hash) => {
    globalThis.__phone.sheet = { cues: [
      { timestamp_ms: 4000, shot_type: 'closeUp', slot_role: 'close' },
      { timestamp_ms: 9000, shot_type: 'bRollClip', slot_role: 'broll', clip_id: 'clip-1' },
    ] };
    return globalThis.__backing.load({ path: 'file:///t1', trackId: 't1', rowHash: hash, fileHash: hash, headphones: 'wired', title: 'Korey - No Other Name (1)' });
  }, HASH);
  await page.waitForTimeout(600);
  expect((await t(page, 'cues-track').innerText()).includes('No Other Name'), `${tag}: it names the track`);
  expect(await t(page, 'cue-row-0').count() === 1 && await t(page, 'cue-row-1').count() === 0, `${tag}: the saved camera cut is listed, the clip cue is not`);
  expect((await t(page, 'cue-row-0').innerText()).replace(/\s+/g, ' ').includes('0:04.0 Close'), `${tag}: as a time and a camera`);
  expect(await t(page, 'cues-save').getAttribute('aria-disabled') === 'true', `${tag}: nothing to save yet`);

  // Play, and tap cameras as it goes.
  await t(page, 'cues-play').click(); await page.waitForTimeout(900);
  await t(page, 'cue-side').click(); await page.waitForTimeout(300);
  expect((await t(page, 'cues-note').innerText()).startsWith('Cut to Side at '), `${tag}: a tap says what it did, got "${await t(page, 'cues-note').innerText()}"`);
  await page.waitForTimeout(900);
  await t(page, 'cue-main').click(); await page.waitForTimeout(300);
  const rows = await page.locator('[data-testid^="cue-row-"]').count();
  expect(rows === 3, `${tag}: three cuts after two taps, got ${rows}`);
  const times = await page.locator('[data-testid^="cue-go-"]').evaluateAll((els) => els.map((e) => e.textContent));
  expect(JSON.stringify(times) === JSON.stringify([...times].sort()), `${tag}: in time order, got ${times.join(' | ')}`);
  expect(new Set(times.map((x) => x.slice(0, 6))).size === 3, `${tag}: each tap landed at its own moment, not all at one, got ${times.join(' | ')}`);
  expect((await t(page, 'cues-save').innerText()).includes('Save these cuts'), `${tag}: Save is offered`);
  await t(page, 'cues-play').click(); await page.waitForTimeout(300);
  await t(page, 'cues-save').scrollIntoViewIfNeeded();
  await shot(page, `I1-cues-${w}`);

  // Every control is a full touch target and none run off the side.
  const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="cue-"],[data-testid^="cues-"]')].filter((e) => e.getAttribute('role') === 'button').map((e) => { const r = e.getBoundingClientRect(); return { id: e.getAttribute('data-testid'), x: r.x, w: r.width, h: r.height }; }));
  for (const b of boxes) { if (b.h < 43.5) problems.push(`${tag}: "${b.id}" is only ${Math.round(b.h)}px high`); if (b.x < -0.5 || b.x + b.w > w + 0.5) problems.push(`${tag}: "${b.id}" runs off the side`); }
  expect(boxes.length >= 10, `${tag}: found the controls to measure, got ${boxes.length}`);

  // Remove one, then save: the clip cue made on the website goes back with it.
  await t(page, 'cue-remove-0').click(); await page.waitForTimeout(150);
  expect(await page.locator('[data-testid^="cue-row-"]').count() === 2, `${tag}: Remove takes one out`);
  await t(page, 'cues-save').click(); await page.waitForTimeout(300);
  const posted = (await calls(page, 'api')).filter((c) => c[1] === 'POST' && c[2] === '/api/cue-sheets').at(-1)?.[3];
  expect(posted?.track_hash === HASH && posted?.name === 'Default' && posted?.fallback_behaviour === 'hold_last', `${tag}: saved under the track, got ${JSON.stringify(posted).slice(0, 160)}`);
  expect(posted?.cues?.length === 3 && posted.cues.some((c) => c.clip_id === 'clip-1'), `${tag}: two camera cuts and the clip cue that was already there, got ${JSON.stringify(posted?.cues)}`);
  expect((await t(page, 'cues-note').innerText()).startsWith('Saved. 2 cuts'), `${tag}: it says it saved`);
  expect(await t(page, 'cues-save').getAttribute('aria-disabled') === 'true', `${tag}: and Save rests`);

  // A failed save says so and keeps the cuts.
  await page.evaluate(() => { globalThis.__phone.saveCuesFails = true; });
  await t(page, 'cue-close').click(); await page.waitForTimeout(250);
  await t(page, 'cues-save').click(); await page.waitForTimeout(300);
  expect((await t(page, 'cues-note').innerText()).includes('could not save'), `${tag}: a failed save says so`);
  expect(await page.locator('[data-testid^="cue-row-"]').count() >= 2, `${tag}: and nothing is lost`);
  await context.close();
}

await browser.close();
console.log(problems.length ? problems.join('\n') : 'ALL GOOD');
console.log(`${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
