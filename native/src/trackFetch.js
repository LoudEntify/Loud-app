// Getting an uploaded backing track onto the phone: the decisions.
//
// ── WHY THIS IS A FILE OF ITS OWN ─────────────────────────────
// trackLoader.js did this and imported the phone's file system at the
// top, which meant it could only ever run on a phone. It had also never
// run on one: it called file functions that Expo removed from that
// import two SDK versions ago, so every one of them threw, and nothing
// here could have caught it because nothing here could execute.
//
// So the DECISIONS live in this file and touch nothing: the file system,
// the hash and the signed-URL call are handed in. tests/track-fetch
// .test.mjs runs every branch with fakes. trackLoader.js is now only the
// wiring of the real ones.
//
// ── THE IDENTITY CHECK IS THE POINT ───────────────────────────
// The downloaded bytes are hashed and compared with the hash on the
// row. That is not belt-and-braces: a cue sheet is a list of times, and
// times only mean anything against one recording, so playing a file
// that is not the one the sheet was written against puts every cue in
// the wrong place (lib/audio/tracks.js trackIdentityOk). The check is
// here, at the only moment both hashes exist.
//
// Imports NOTHING, like ./backingTrackHost.js and for its reason: the
// bundler's alias for the shared library does not resolve in plain Node,
// and a module that cannot be loaded there cannot be tested there. The
// identity rule is handed in with everything else.

/**
 * @param fs        { cachePathFor(id), exists(path), remove(path),
 *                    ensureDir(), download(url, to, onProgress), move(from, to) }
 *                  — every one async, every one may throw.
 * @param hashFile  (path) => Promise<string|null>
 * @param signedUrl (id) => Promise<{ ok, url, error }>
 * @param rules     { trackIdentityOk, describeIdentity } from
 *                  lib/audio/tracks.js. Required: a fetcher with no
 *                  identity rule would play whatever arrived.
 */
export function createTrackFetcher({ fs, hashFile, signedUrl, rules }) {
  if (typeof rules?.trackIdentityOk !== 'function' || typeof rules?.describeIdentity !== 'function') {
    throw new Error('createTrackFetcher needs the identity rules');
  }
  const safeHash = async (path) => { try { return await hashFile(path); } catch { return null; } };
  const quietly = async (fn) => { try { await fn(); } catch { /* best effort: a failed tidy-up is not the failure to report */ } };

  /**
   * Fetch a track and return the local path, with its identity checked.
   *
   * Returns `{ ok, path, reason, cached }`. A refusal carries the
   * sentence to show, never a bare false: an artist whose track will not
   * load needs to know whether to pick a different file or to re-upload
   * this one.
   */
  return async function fetchTrack({ id, rowHash, onProgress } = {}) {
    if (!id) return { ok: false, reason: 'No track was chosen.' };

    let path;
    try { path = fs.cachePathFor(id); } catch { path = null; }
    if (!path) return { ok: false, reason: 'This phone has nowhere to keep a track.' };

    // Already here from a previous cue? Re-verify rather than trust the
    // cache: a half-written file from an interrupted download would
    // otherwise be played as if it were the track.
    let have = false;
    try { have = Boolean(await fs.exists(path)); } catch { have = false; }
    if (have) {
      const cachedHash = await safeHash(path);
      if (rules.trackIdentityOk({ rowHash, fileHash: cachedHash }).ok) {
        return { ok: true, path, reason: null, cached: true };
      }
      // Wrong or unreadable: delete it rather than leave it to be found
      // again, and fall through to a fresh download.
      await quietly(() => fs.remove(path));
    }

    let signed;
    try { signed = await signedUrl(id); } catch (e) { signed = { ok: false, error: e?.message }; }
    if (!signed?.ok) return { ok: false, reason: signed?.error || 'We could not reach that track.' };
    if (!signed.url) return { ok: false, reason: 'That track has no file behind it.' };

    // Downloaded to a temporary name and moved into place only once it is
    // whole AND proven, so an interrupted download cannot leave a file
    // that looks like a cached track.
    const partial = `${path}.part`;
    try {
      await fs.ensureDir();
      const done = await fs.download(signed.url, partial, (fraction) => {
        if (onProgress && Number.isFinite(fraction)) onProgress(Math.min(1, Math.max(0, fraction)));
      });
      if (!done) {
        await quietly(() => fs.remove(partial));
        return { ok: false, reason: 'The download did not finish.' };
      }

      const fileHash = await safeHash(partial);
      const ident = rules.trackIdentityOk({ rowHash, fileHash });
      if (!ident.ok) {
        await quietly(() => fs.remove(partial));
        return { ok: false, reason: rules.describeIdentity(ident) };
      }

      await fs.move(partial, path);
      return { ok: true, path, reason: null, cached: false };
    } catch (e) {
      await quietly(() => fs.remove(partial));
      return { ok: false, reason: e?.message || 'We could not fetch that track.' };
    }
  };
}
