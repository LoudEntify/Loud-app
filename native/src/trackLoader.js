// Getting an uploaded backing track onto the phone and into the show:
// the wiring.
//
// The decisions are in ./trackFetch.js, where they can be tested. This
// file only hands that function the phone's real file system, the real
// hash and the real signed-URL call.
//
// ── THE IMPORT THAT BROKE IT ──────────────────────────────────
// This used to be `import * as FileSystem from 'expo-file-system'`. In
// the Expo SDK this app is on, that import still has getInfoAsync,
// makeDirectoryAsync, createDownloadResumable and the rest — and every
// one of them throws the moment it is called, with a message saying it
// has moved. So cueing a track failed every time, on the first line that
// touched a file, and it had never been run on a phone to find out
// (the APK did not build between 6 and 8 November).
//
// They live at 'expo-file-system/legacy', which is a supported import
// with its own native module still shipped. That is used rather than
// rewriting onto the new File classes because a resumable download with
// a progress callback is exactly what the legacy API has and what a
// 30 MB track on a venue's Wi-Fi needs.
//
// ── WHY IT DOWNLOADS AT ALL ───────────────────────────────────
// The native mixer decodes a local file, because the samples have to be
// mixed into the published audio and a streaming player hands over
// none (see LoudBackingTrack.kt). So an uploaded track is fetched to a
// cache file first.
import * as LegacyFS from 'expo-file-system/legacy';
import { api } from './api';
import { sha256OfFile } from './fileHash';
import { createTrackFetcher } from './trackFetch';
import { trackIdentityOk, describeIdentity } from '@loud/lib/audio/tracks.js';

/** Where fetched tracks live. One file per track id, so re-cueing the same track re-uses it. */
const cacheDir = () => (LegacyFS.cacheDirectory ? `${LegacyFS.cacheDirectory}backing-tracks/` : null);

const phoneFs = {
  cachePathFor: (id) => (cacheDir() ? `${cacheDir()}${id}` : null),
  exists: async (path) => (await LegacyFS.getInfoAsync(path)).exists,
  remove: (path) => LegacyFS.deleteAsync(path, { idempotent: true }),
  ensureDir: () => LegacyFS.makeDirectoryAsync(cacheDir(), { intermediates: true }),
  download: async (url, to, onProgress) => {
    const task = LegacyFS.createDownloadResumable(url, to, {}, (p) => {
      if (p.totalBytesExpectedToWrite > 0) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
    });
    const done = await task.downloadAsync();
    // A 404 from storage is still a "finished" download as far as the
    // file system is concerned: it has saved the error page. Only a 2xx
    // is a track.
    return Boolean(done?.uri) && (done.status == null || (done.status >= 200 && done.status < 300));
  },
  move: (from, to) => LegacyFS.moveAsync({ from, to }),
};

/**
 * Fetch a track and return the local path, with its identity checked.
 * `{ ok, path, reason, cached }` — see ./trackFetch.js.
 */
export function fetchTrack({ id, rowHash, accessToken, onProgress }) {
  const fetcher = createTrackFetcher({
    fs: phoneFs,
    hashFile: sha256OfFile,
    rules: { trackIdentityOk, describeIdentity },
    signedUrl: async (trackId) => {
      const r = await api(`/api/tracks/url?id=${encodeURIComponent(trackId)}`, { accessToken });
      return { ok: r.ok, url: r.data?.url || null, error: r.data?.error || null };
    },
  });
  return fetcher({ id, rowHash, onProgress });
}

/** Forget every cached track. For a sign-out: another account's tracks are not this account's. */
export async function clearTrackCache() {
  const dir = cacheDir();
  if (!dir) return;
  await LegacyFS.deleteAsync(dir, { idempotent: true }).catch(() => {});
}
