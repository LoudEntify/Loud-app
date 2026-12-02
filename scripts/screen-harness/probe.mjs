// A quick look at one screen: node probe.mjs <screen> [width] [height]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
import path from 'node:path';
const H = path.dirname(new URL(import.meta.url).pathname);
const [screen = 'console', w = '390', h = '844', phoneJson = '{}'] = process.argv.slice(2);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('pageerror:', String(e).slice(0, 600)));
await page.addInitScript((p) => { globalThis.__phone = { available: true, current: true, calls: [], ...p }; }, JSON.parse(phoneJson));
await page.goto('file://' + path.join(H, 'out/index.html') + `?screen=${screen}`);
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(H, `out/shots/probe-${screen}.png`) });
console.log((await page.evaluate(() => document.body.innerText)).slice(0, 700));
await browser.close();
