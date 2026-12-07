// The illustrative performer pictures: the manifest matches the files on
// disk. They were the old homepage's mosaic. Since 7 December the
// homepage is the live site's (tests/front-door.test.mjs) and the mosaic
// is gone, but /artists and /fans still show these pictures
// (components/site/DemoScreens.jsx), so the manifest and this check stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGES, IMAGE_DIR, TILE_HEIGHT } from '../components/landing/tiles.js';

const ROOT = new URL('..', import.meta.url).pathname;
const DIR = join(ROOT, 'public', IMAGE_DIR);

function webpSize(path) {
  const b = readFileSync(path);
  assert.equal(b.toString('latin1', 0, 4), 'RIFF'); assert.equal(b.toString('latin1', 8, 12), 'WEBP');
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8L') { const bits = b.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
  if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  throw new Error(`unknown WebP chunk ${chunk}`);
}

test('manifest: every picture exists, is lowercase, has its real size and a frame that fits its ratio', () => {
  const onDisk = readdirSync(DIR).filter((f) => f.endsWith('.webp')).sort();
  assert.deepEqual(IMAGES.map((i) => i.file).sort(), onDisk, 'the manifest lists exactly the files in public/landing/performers');
  for (const img of IMAGES) {
    assert.equal(img.file, img.file.toLowerCase(), `${img.file} is lowercase`);
    const [w, h] = webpSize(join(DIR, img.file));
    assert.deepEqual([img.w, img.h], [w, h], `${img.file} size`);
    assert.ok(['phone', 'fold', 'desktop'].includes(img.frame), `${img.file} frame`);
    const ratio = w / h;
    const nearest = ratio < 0.8 ? 'phone' : ratio > 1.25 ? 'desktop' : 'fold';
    if (Math.abs(ratio - 0.75) > 0.01) assert.equal(img.frame, nearest, `${img.file} (${ratio.toFixed(2)}) goes in the ${nearest} frame`);
    else assert.ok(img.frame !== 'desktop', `${img.file} is 3:4, so phone or fold, never desktop`);
    assert.ok(img.label === null || (typeof img.label === 'string' && img.label.length > 0), `${img.file} label`);
    assert.match(img.focus, /^\d+% \d+%$/, `${img.file} focus`);
  }
});
