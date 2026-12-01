// lib/showCover.js — a show's cover: a picture or a short video.
//
// Korey, 1 Dec, point 8: "make it possible to upload a picture or video
// file of not more than 50 MB and once uploaded the video should play
// from beginning to end in a loop, with mute and unmute icon so if the
// artist uses a video to advertise for the show other users and artist
// can hear what is being said or played."
//
// The rules, with nothing in them but strings and numbers, so the
// server, the website and the app share them and they run in Node.
//
// A cover lives in its own public bucket. It is public because a cover
// is an advert: it is on Discover and on the show's public page, for
// people who are not signed in. Nothing else goes in that bucket.
//
// Whether a cover is a picture or a video is read from its address. The
// server chooses the address and ends it with the kind's own extension
// (`coverObjectPath`), so nothing has to be stored beside the address
// to know how to draw it.

export const COVER_BUCKET = 'show-covers';
export const MAX_COVER_MB = 50;
export const MAX_COVER_BYTES = MAX_COVER_MB * 1024 * 1024;

const PICTURE = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };
const VIDEO = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'video/x-m4v': 'm4v' };
export const COVER_TYPES = Object.freeze({ ...PICTURE, ...VIDEO });
export const COVER_MIME_TYPES = Object.freeze(Object.keys(COVER_TYPES));
const VIDEO_EXT = new Set(Object.values(VIDEO));
const PICTURE_EXT = new Set([...Object.values(PICTURE), 'jpeg']);

const clean = (t) => String(t || '').toLowerCase().split(';')[0].trim();

/** 'picture' | 'video' | null, from a content type. */
export function coverKindOfType(contentType) {
  const t = clean(contentType);
  if (PICTURE[t]) return 'picture';
  if (VIDEO[t]) return 'video';
  return null;
}

/** 'picture' | 'video' | null, from a cover's address. Anything not recognised as a video is drawn as a picture. */
export function coverKindOfUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  const ext = url.split(/[?#]/)[0].toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  if (VIDEO_EXT.has(ext)) return 'video';
  return 'picture';
}

/** Megabytes, to one decimal place, for a sentence. */
export const megabytesOf = (bytes) => Math.round((Number(bytes) || 0) / 104857.6) / 10;

/**
 * Is this file allowed as a cover? Returns { ok, kind } or { ok: false, error }.
 * The same sentence on the phone before the upload and on the server.
 */
export function checkCover({ contentType, size } = {}) {
  const kind = coverKindOfType(contentType);
  if (!kind) return { ok: false, error: 'A cover is a picture (JPG, PNG, WebP) or a video (MP4, MOV, WebM).' };
  const n = Number(size);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: 'We could not read that file. Choose it again.' };
  if (n > MAX_COVER_BYTES) return { ok: false, error: `That file is ${megabytesOf(n)} MB. A cover can be up to ${MAX_COVER_MB} MB.` };
  return { ok: true, kind };
}

/** Where a cover is kept: the artist's own folder, a name nobody can guess, the kind's extension. */
export function coverObjectPath(userId, contentType, id) {
  const ext = COVER_TYPES[clean(contentType)];
  if (!userId || !ext || !id) return null;
  return `${userId}/${String(id).replace(/[^a-zA-Z0-9-]/g, '')}.${ext}`;
}

export const isOwnCoverPath = (path, userId) => typeof path === 'string' && Boolean(userId)
  && path.startsWith(`${userId}/`) && !path.includes('..') && /^[^/]+\/[a-zA-Z0-9-]+\.[a-z0-9]+$/.test(path);

/** The public address of a cover. `root` is the Supabase project URL. */
export function coverPublicUrl(root, path) {
  const base = String(root || '').replace(/\/+$/, '');
  return base && path ? `${base}/storage/v1/object/public/${COVER_BUCKET}/${path}` : null;
}

/**
 * Is this address one of this artist's own covers in our bucket?
 *
 * A booking carries the cover as an address. Without this check a show
 * could be booked with any address at all as its cover, and every
 * viewer's phone would fetch it.
 */
export function isOwnCoverUrl(url, { root, userId } = {}) {
  if (typeof url !== 'string' || !root || !userId) return false;
  const start = `${String(root).replace(/\/+$/, '')}/storage/v1/object/public/${COVER_BUCKET}/`;
  if (!url.startsWith(start)) return false;
  const path = url.slice(start.length);
  if (/[?#]/.test(path)) return false;
  const ext = path.match(/\.([a-z0-9]+)$/)?.[1] || '';
  return isOwnCoverPath(path, userId) && (VIDEO_EXT.has(ext) || PICTURE_EXT.has(ext));
}
