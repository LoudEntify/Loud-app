// lib/pipeline/recordingWords.js — what a screen says about a show's
// recording, and how often it asks. Pure, with no server code behind it,
// so the website and the phone can both import it
// (lib/pipeline/showRecording.js is the server's half).

/** How often the post-show screen asks, and for how long. */
export const RECORDING_POLL_MS = 5000;
export const RECORDING_POLL_FOR_MS = 12 * 60 * 1000;

/**
 * Why a recording was not saved, worked out from the recorder's own
 * words. Pure. → 'too_big' | 'storage_refused' | 'no_storage' | null.
 *
 * 'too_big' is the one seen for real: staging, 24 Dec 2026, "S3 upload
 * failed: 413 EntityTooLarge". The storage plan caps the size of one
 * file, and a show's recording was over it.
 */
export function recorderCause(reason) {
  const r = String(reason || '');
  if (/\b413\b|EntityTooLarge|too large|exceeded the maximum allowed size/i.test(r)) return 'too_big';
  if (/NoSuchBucket|bucket (does not exist|not found)/i.test(r)) return 'no_storage';
  if (/\b40[13]\b|AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch/i.test(r)) return 'storage_refused';
  return null;
}

const CAUSE_WORDS = Object.freeze({
  too_big: 'It was too big for the storage it is kept in, which refuses a file of that size. Nothing was wrong with your show or your devices.',
  storage_refused: 'The storage it is kept in refused the recorder. Nothing was wrong with your show or your devices.',
  no_storage: 'The storage it is kept in could not be found. Nothing was wrong with your show or your devices.',
});

/**
 * The one line said for each state: ready, finalising, failed, none.
 *
 * `storageLine` (lib/pipeline/recorderStorage.js recorderStorageLine) is
 * set when the recorder's storage is a different project from the
 * site's own. It then is the reason, whatever the recorder said: a
 * refusal by that other project (24 Dec: "413 EntityTooLarge", twice)
 * says nothing about this one.
 */
export function recordingLine(state, { reason = null, waitedMs = 0, storageLine = null } = {}) {
  if (state === 'ready') return 'Recording ready';
  if (state === 'finalising') return waitedMs > 3 * 60 * 1000 ? 'The recording is still being saved. A long show takes a few minutes. You can leave this page: it will be on your profile when it is done.' : 'The recording is being saved. This usually takes under a minute.';
  if (state === 'failed') {
    const why = storageLine || CAUSE_WORDS[recorderCause(reason)];
    return `The recording could not be saved.${why ? ` ${why}` : ''}${reason ? ` What the recorder said: ${reason}` : ''}`;
  }
  return `This show was not recorded.${storageLine ? ` ${storageLine}` : ''}`;
}
