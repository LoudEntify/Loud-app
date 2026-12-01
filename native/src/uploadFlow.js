// Uploading a file from the phone: the decisions.
//
// Three steps, the same three lib/brollUpload.js uses, through the same
// routes:
//
//   1. ask the server for a signed upload URL        (small JSON)
//   2. PUT the file straight to storage              (the big transfer)
//   3. ask the server to register it                 (small JSON)
//
// The middle step never touches our server, so a 100MB clip does not go
// through a serverless function — that is why the web does it this way,
// and copying the shape means one storage layout and one set of quota
// rules rather than a second definition of "your clips".
//
// This file touches nothing: the hash, the API call and the transfer
// are handed in, so tests/upload-flow.test.mjs can run every branch.
// upload.js is the wiring of the real ones. It was one file until
// 30 November, when it turned out its first line that touched a file had
// been throwing on every upload and nothing here could have shown it.

export const KIND = Object.freeze({
  broll: {
    api: '/api/broll',
    type: ['video/*'],
    what: 'video',
    hashed: false,
    tooBig: 'That clip is over the limit. Trim it, or upload it on the website.',
  },
  track: {
    api: '/api/tracks',
    type: ['audio/*'],
    what: 'track',
    hashed: true,
    tooBig: 'That track is over the limit. Upload it on the website.',
  },
  // A show's cover: a picture or a short video (lib/showCover.js). The
  // same three steps; what comes back is the cover's address.
  cover: {
    api: '/api/artist/cover',
    type: ['image/*', 'video/*'],
    what: 'cover',
    hashed: false,
    tooBig: 'That file is over 50 MB. Choose a smaller picture or a shorter video.',
  },
});

// What a file is, from its name, when the picker would not say.
//
// Android's picker reports a type for most files and not for all: a
// track from a file manager or a cloud drive can arrive as
// application/octet-stream, or with no type. The upload route refuses
// anything that is not audio/ (lib/trackLimits.js looksLikeAudio), so a
// perfectly good .m4a was turned away as "not an audio file". The name
// is the next best evidence, and it is what a person would go by.
const BY_EXTENSION = Object.freeze({
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff', weba: 'audio/webm',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
});

/**
 * The content type to send for a file of this kind.
 *
 * The picker's own answer when it is a real type of the right family;
 * otherwise the extension's; otherwise the picker's answer unchanged,
 * so the route refuses it in its own words rather than this guessing.
 */
export function contentTypeFor(kind, file) {
  // A cover may be a picture or a video, so a kind can have two families.
  const families = (KIND[kind]?.type || []).map((t) => t.split('/')[0]).filter(Boolean);
  const inFamily = (t) => !families.length || families.some((f) => t.startsWith(`${f}/`));
  const said = String(file?.mimeType || '').toLowerCase();
  const real = said && !said.includes('*') && said !== 'application/octet-stream';
  if (real && inFamily(said)) return said;
  const ext = String(file?.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const guessed = ext ? BY_EXTENSION[ext] : null;
  if (guessed && inFamily(guessed)) return guessed;
  return real ? said : '';
}

/**
 * storage-js has returned signedUrl as both an absolute URL and a
 * project-relative path across versions. Normalised here rather than in
 * the route, so an upgrade that changes the shape is one line in one
 * place instead of a broken upload nobody can explain.
 *
 * `root` is the storage host (the Supabase project URL). A relative
 * path with no root to hang it on is refused rather than guessed.
 */
export function absoluteUploadUrl(signedUrl, root) {
  if (!signedUrl) return null;
  if (/^https?:\/\//i.test(signedUrl)) return signedUrl;
  const base = String(root || '').replace(/\/+$/, '');
  if (!base) return null;
  // The storage API lives under /storage/v1; a path that does not say so
  // is relative to it, not to the project root.
  const path = signedUrl.startsWith('/') ? signedUrl : `/${signedUrl}`;
  return /^\/storage\/v1\//.test(path) ? `${base}${path}` : `${base}/storage/v1${path}`;
}

/**
 * @param api      (path, { method, body }) => Promise<{ ok, data }>
 * @param hashFile (uri) => Promise<string>
 * @param putFile  ({ url, file, contentType, onProgress }) => Promise<void>, rejects with a sentence
 * @param storageRoot the storage host, for a relative signed URL
 */
export function createUploader({ api, hashFile, putFile, storageRoot, sizeOf = null }) {
  /**
   * Hash (tracks only), sign, transfer, register. `onProgress(fraction)`
   * runs during the transfer, which is the only part worth showing.
   *
   * Returns { ok, clip } or { ok: false, error } — never throws, because
   * every caller is a screen and a thrown upload is a blank screen.
   */
  return async function uploadFile({ kind, file, onProgress } = {}) {
    const spec = KIND[kind];
    if (!spec) return { ok: false, error: 'Unknown kind of file.' };
    if (!file?.uri) return { ok: false, error: 'No file was chosen.' };

    const contentType = contentTypeFor(kind, file);
    if (!contentType) {
      const choose = { track: 'an audio file, such as an MP3 or M4A', cover: 'a picture, such as a JPG or PNG, or a video, such as an MP4' }[spec.what] || 'a video file, such as an MP4';
      return { ok: false, error: `We could not tell what kind of file that is. Choose ${choose}.` };
    }
    // The picker usually knows the size. When it does not, ask the file:
    // the route needs a real number to check the allowance against.
    let size = Number(file.size) || 0;
    if (!(size > 0) && sizeOf) { try { size = Number(await sizeOf(file.uri)) || 0; } catch { size = 0; } }
    if (!(size > 0)) return { ok: false, error: 'We could not read that file. Choose it again.' };

    // The hash is the track's identity, which is what makes an uploaded
    // track the same track as the local file an artist has been cueing
    // against, so it cannot be faked or skipped. /api/tracks/upload-url
    // refuses without one.
    let sha256 = null;
    if (spec.hashed) {
      try {
        sha256 = await hashFile(file.uri);
      } catch (e) {
        return { ok: false, error: `We could not read that file to check it: ${String(e?.message || e)}` };
      }
      if (!sha256) return { ok: false, error: 'We could not read that file to check it.' };
    }

    let signed;
    try {
      signed = await api(`${spec.api}/upload-url`, {
        method: 'POST',
        body: { filename: file.name, size, contentType, ...(sha256 ? { sha256 } : {}) },
      });
    } catch (e) {
      return { ok: false, error: `We could not start that upload: ${String(e?.message || e)}` };
    }
    if (!signed?.ok) return { ok: false, error: signed?.data?.error || 'We could not start that upload.' };

    // Same artist, same bytes: the route skips the transfer and hands back
    // the track it already has. That is a success, not a duplicate — an
    // artist re-adding a track they already own should see it appear.
    if (signed.data?.alreadyHave) return { ok: true, clip: signed.data.track || null, alreadyHave: true };

    const url = absoluteUploadUrl(signed.data?.signedUrl, storageRoot);
    if (!url) return { ok: false, error: 'We could not work out where to send the file.' };

    try {
      await putFile({ url, file, contentType: signed.data?.contentType || contentType, onProgress });
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }

    let reg;
    try {
      reg = await api(`${spec.api}/register`, {
        method: 'POST',
        body: { path: signed.data?.path, filename: file.name, ...(sha256 ? { sha256 } : {}) },
      });
    } catch (e) {
      reg = { ok: false, data: { error: String(e?.message || e) } };
    }
    // The file is in storage at this point. A failed register is a thing
    // the artist should hear about plainly rather than a silent orphan.
    if (!reg?.ok) return { ok: false, error: reg?.data?.error || 'The file uploaded but we could not add it to your library.' };
    return { ok: true, clip: reg.data?.clip || reg.data?.track || null };
  };
}
