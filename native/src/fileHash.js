// The SHA-256 of a file on the phone.
//
// ── WHY THERE ARE TWO WAYS TO DO IT ───────────────────────────
// A backing track's hash is its identity: it is what makes an uploaded
// track the same track as the one a cue sheet was written against. So it
// is computed on every upload and again on every cue, and if it cannot
// be computed nothing can be uploaded and nothing can be cued.
//
// The first version read the file into a base64 string, decoded that
// into a byte array one character at a time, and hashed the array. For
// a 30 MB track that is a 40 MB string, a 30 MB array and several
// seconds with the screen frozen. It also called a file function Expo
// had removed, so it threw before any of that could happen: every
// upload and every cue from the phone failed at this line.
//
// Now the phone's own code does it in a 64 KB loop (sha256OfFile in the
// loud-camera module), which holds almost nothing in memory. Where that
// is not available — an iPhone today, or an older build still installed
// — it falls back to reading the bytes with Expo's current file API. Two
// independent routes to the same sixty-four characters, because this is
// a line the whole feature stands on and it could not be run before
// shipping.
import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import * as LoudCamera from '../modules/loud-camera';

const HEX64 = /^[0-9a-f]{64}$/;

const toHex = (buffer) => Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, '0')).join('');

/** In JavaScript, with the file's bytes read whole. The fallback. */
export async function sha256InJs(uri) {
  const bytes = await new File(uri).bytes();
  return toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
}

/**
 * The file's SHA-256 as lowercase hex. Throws only if BOTH routes fail,
 * with the reason from the last one, so a caller can say why.
 */
export async function sha256OfFile(uri) {
  if (!uri) throw new Error('no file to check');
  try {
    const n = await LoudCamera.sha256OfFile(uri);
    if (n?.ok && typeof n.sha256 === 'string' && HEX64.test(n.sha256)) return n.sha256;
  } catch { /* fall through to the JavaScript route */ }
  const hex = await sha256InJs(uri);
  if (!HEX64.test(hex)) throw new Error('that file could not be read');
  return hex;
}
