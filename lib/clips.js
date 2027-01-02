// lib/clips.js — the rules for cutting a clip out of a recording.
//
// Korey, 2 Jan 2027: "When artist taps share, it should pop up an edit
// page where they can trim or edit the clip, save what they have edited
// as clips and then share."

export const MIN_CLIP_MS = 1000;
export const MAX_CLIP_MS = 90000;
export const MAX_TITLE = 80;

const whole = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : null);

/** What the request may be, checked against the recording it is cut from. */
export function checkClipRequest(body, durationMs) {
  const startMs = whole(body?.startMs);
  let endMs = whole(body?.endMs);
  const title = String(body?.title || '').trim().slice(0, MAX_TITLE);
  if (startMs == null || endMs == null || startMs < 0) return { error: 'Choose where the clip starts and ends.' };
  if (durationMs) endMs = Math.min(endMs, durationMs);
  if (endMs - startMs < MIN_CLIP_MS) return { error: 'A clip has to be at least a second long.' };
  if (endMs - startMs > MAX_CLIP_MS) return { error: 'A clip can be up to 90 seconds.' };
  if (!title) return { error: 'Give the clip a name.' };
  return { startMs, endMs, title, sound: body?.sound !== false, visibility: body?.visibility === 'public' ? 'public' : 'private' };
}

/** Where a clip's file lives: always inside its own artist's folder. */
export const clipPath = (artistId, clipId) => `clips/${artistId}/${clipId}.mp4`;

/** A stored path is signed only if it is where this artist's clips go. */
export const isOwnClipPath = (path, artistId) => typeof path === 'string' && path.startsWith(`clips/${artistId}/`) && !path.includes('..');

const seconds = (ms) => (ms / 1000).toFixed(3);

/**
 * The cut. The streams are copied rather than re-made, so a 90 second
 * clip takes seconds and loses no quality.
 */
export function ffmpegArgs({ input, startMs, endMs, sound, output }) {
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-ss', seconds(startMs), '-i', input, '-t', seconds(endMs - startMs),
    '-map', '0:v:0?', ...(sound ? ['-map', '0:a:0?', '-c:a', 'copy'] : ['-an']),
    '-c:v', 'copy', '-avoid_negative_ts', 'make_zero', '-movflags', '+faststart',
    output,
  ];
}

/** A recording whose file never reached storage: there is nothing to play or cut. */
export const didNotSave = (r) => Boolean(r) && (r.size_bytes === 0 || String(r.ended_reason || '').startsWith('S3 upload failed'));
