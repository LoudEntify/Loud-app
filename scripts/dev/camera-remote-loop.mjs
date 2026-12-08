// scripts/dev/camera-remote-loop.mjs — the camera remote, end to end, on
// a developer's machine.
//
// CI has no camera service keys, and the pairing route refuses every
// request without them, so this loop cannot run there. It runs against a
// local site started with stand-in keys (any values) and the local
// database with every migration applied:
//
//   LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=<32 characters> LIVEKIT_URL=ws://localhost:7880 next dev
//   PLAYWRIGHT_PATH=<path to playwright> node scripts/dev/camera-remote-loop.mjs
//
// It prints each answer. What to expect is in the pull request that
// added it (8 Dec 2026): a request for an unredeemed code, nonsense, a
// stranger's camera, no sign-in and a wrong device secret are refused
// (404, 400, 404, 401, 403); a real request comes back to the phone at
// its next check-in; the list shows what the phone reported.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const B = process.env.BASE_URL || 'http://localhost:3000';
const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
await p.goto(`${B}/auth`, { waitUntil: 'networkidle' });
await p.fill('#auth-email', 'synth-ama@synthetic.loudentify.invalid'); await p.fill('#auth-password', 'synthetic-pass'); await p.click('button[type=submit]');
await p.waitForURL(/dashboard/, { timeout: 20000 }).catch(() => {});
const token = await p.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k)); if (v?.access_token) return v.access_token; } catch {} } return null; });
await b.close();
const post = async (path, body, auth = true) => { const r = await fetch(`${B}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const out = (label, v) => console.log(label, JSON.stringify(v));
const inv = await post('/api/camfeed/pair', { action: 'invite', role: 'close', context: 'rehearsal' }); out('invite', { status: inv.status, role: inv.data?.pairing?.role, code: Boolean(inv.data?.pairing?.code) });
const id = inv.data.pairing.id;
out('control before it is redeemed', await post('/api/camfeed/pair', { action: 'control', id, change: { zoom: 2 } }));
const red = await post('/api/camfeed/pair', { code: inv.data.pairing.code }, false); out('redeem', { status: red.status, pairingId: Boolean(red.data?.pairingId), secret: Boolean(red.data?.deviceSecret) });
const cred = { pairingId: red.data.pairingId, deviceSecret: red.data.deviceSecret };
const s1 = await post('/api/camfeed/session', { ...cred, state: { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 }, seq: 0, junk: 'x' } }, false); out('check-in 1', { status: s1.status, remote: s1.data?.remote });
await new Promise((r) => setTimeout(r, 400));
const l1 = await post('/api/camfeed/pair', { action: 'list' }); out('list 1', l1.data.pairings.filter((x) => x.id === id).map((x) => ({ device: x.device, remote: x.remote })));
out('control', await post('/api/camfeed/pair', { action: 'control', id, change: { zoom: 2.5, facing: 'back' } }));
out('control: nonsense', await post('/api/camfeed/pair', { action: 'control', id, change: { zoom: 'far' } }));
out('control: someone else\'s id', await post('/api/camfeed/pair', { action: 'control', id: '00000000-0000-4000-8000-000000000000', change: { zoom: 2 } }));
const anon = await fetch(`${B}/api/camfeed/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'control', id, change: { zoom: 3 } }) }); out('control: not signed in', { status: anon.status });
const s2 = await post('/api/camfeed/session', { ...cred, state: { zoom: 1, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 }, seq: 0 } }, false); out('check-in 2', { status: s2.status, remote: s2.data?.remote });
const s3 = await post('/api/camfeed/session', { ...cred, state: { zoom: 2.5, facing: 'back', flip: false, turned: false, limits: { min: 1, max: 5 }, seq: 1 } }, false); out('check-in 3', { status: s3.status });
await new Promise((r) => setTimeout(r, 400));
const l2 = await post('/api/camfeed/pair', { action: 'list' }); out('list 2', l2.data.pairings.filter((x) => x.id === id).map((x) => ({ device: x.device, remote: x.remote })));
const bad = await post('/api/camfeed/session', { pairingId: cred.pairingId, deviceSecret: 'wrong', state: { zoom: 4 } }, false); out('check-in with a wrong secret', { status: bad.status });
