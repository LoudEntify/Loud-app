// lib/pipeline/lutNative.js — a look, in the form the phone's video view
// takes it.
//
// The app's video view (native/modules/loud-camera LoudVideoView) draws
// a look with the same sum as the website's GPU pass, from the same
// table packed the same way (lutGl.js packLutTexture). The table crosses
// from JavaScript to Kotlin as text, so it is base64. A look is 17 x 17
// x 17 colours: about 26,000 characters, made once per look and kept.
import { builtInLook } from './lut.js';
import { packLutTexture } from './lutGl.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Bytes to base64, without leaning on a global the phone may not have. */
export function toBase64(bytes) {
  let out = '';
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const a = bytes[i]; const b = i + 1 < n ? bytes[i + 1] : 0; const c = i + 2 < n ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + (i + 1 < n ? B64[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < n ? B64[c & 63] : '=');
  }
  return out;
}

const cache = new Map();

/**
 * @param look { lut, strength }
 * @returns { table, size, strength, key } for the view, or null for a
 *          look that draws nothing (none, an unknown name, or strength 0)
 */
export function nativeLook(look) {
  const name = look?.lut;
  const strength = Math.min(1, Math.max(0, Number(look?.strength ?? 1)));
  if (!name || name === 'none' || !(strength > 0)) return null;
  let packed = cache.get(name);
  if (packed === undefined) {
    const built = builtInLook(name);
    if (!built) { cache.set(name, null); return null; }
    const tex = packLutTexture(built.lut);
    packed = { table: toBase64(tex.data), size: built.lut.size };
    cache.set(name, packed);
  }
  if (!packed) return null;
  return { table: packed.table, size: packed.size, strength, key: `${name}@${strength}` };
}
