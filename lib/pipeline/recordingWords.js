// lib/pipeline/recordingWords.js — what a screen says about a show's
// recording, and how often it asks. Pure, with no server code behind it,
// so the website and the phone can both import it
// (lib/pipeline/showRecording.js is the server's half).

/** How often the post-show screen asks, and for how long. */
export const RECORDING_POLL_MS = 5000;
export const RECORDING_POLL_FOR_MS = 12 * 60 * 1000;

/** The one line said for each state: ready, finalising, failed, none. */
export function recordingLine(state, { reason = null, waitedMs = 0 } = {}) {
  if (state === 'ready') return 'Recording ready';
  if (state === 'finalising') return waitedMs > 3 * 60 * 1000 ? 'The recording is still being saved. A long show takes a few minutes. You can leave this page: it will be on your profile when it is done.' : 'The recording is being saved. This usually takes under a minute.';
  if (state === 'failed') return `The recording could not be saved.${reason ? ` What the recorder said: ${reason}` : ''}`;
  return 'This show was not recorded.';
}
