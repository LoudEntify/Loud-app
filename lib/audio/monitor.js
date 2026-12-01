// Hearing yourself: what the switch says.
//
// Korey, 30 Nov: "when tuning the audio settings for the mic we need to
// be able to hear the effect on our voice. In Settings we should be able
// to hear our voice, and in Kit Check as well, and there should be a
// toggle in both."
//
// The sound is made on the phone (native LoudMonitor.kt). This file is
// the words: every state the switch can be in and the sentence that goes
// with it, in one place, so Settings and Kit Check cannot describe the
// same switch two ways. It imports nothing and is tested in Node
// (tests/audio-monitor.test.mjs).
//
// The phone answers a request to turn the monitor on with a CODE when
// it refuses. The codes are few and each one is something the artist
// can act on:
//
//   speaker      no earphones the phone can see. Through the speaker the
//                microphone hears the monitor and it howls. The artist
//                can say their earphones are in (an adapter the phone
//                does not recognise, or an emulator, both look like
//                this), which is the same rule as cueing a track.
//   live         a show has the microphone. The monitor is fed by the
//                capture that a show takes it from.
//   closed       the microphone is not open on this screen yet.
//   output       the earphone output would not start.
//   unavailable  this build of the app has no monitor in it.

export const MONITOR_TITLE = 'Hear yourself';

/** Reasons the phone gives for stopping the monitor that are not news to the artist. */
export const ROUTINE_STOPS = Object.freeze(['the microphone was closed']);

/** May the switch be used at all? Only while this screen's own microphone capture is open. */
export function monitorAvailable(meter) {
  return Boolean(meter) && meter.source === 'microphone' && !meter.blocked;
}

/**
 * The switch, as the artist should read it.
 *
 * @param on             is the monitor playing right now
 * @param route          'wired' | 'bluetooth' | 'speaker' | 'unknown', where sound is leaving
 * @param refused        the phone's answer when it said no: { reason, error }
 * @param stoppedBecause why the phone turned it off by itself, if it did
 * @param available      monitorAvailable() for this screen
 *
 * Returns { on, line, confirm }. `confirm` is the label of a button that
 * turns it on on the artist's say-so, or null.
 */
export function describeMonitor({ on = false, route = null, refused = null, stoppedBecause = null, available = true } = {}) {
  if (on) {
    return {
      on: true,
      line: route === 'bluetooth'
        ? 'You are hearing yourself. On Bluetooth it arrives late. Wired earphones are better for this.'
        : 'You are hearing yourself, with your settings on it.',
      confirm: null,
    };
  }
  const off = (line, confirm = null) => ({ on: false, line, confirm });

  if (refused) {
    switch (refused.reason) {
      case 'speaker':
        return off('Put your earphones in first. Through the speaker the microphone hears itself and it howls.', 'My earphones are in');
      case 'live':
        return off('Not while you are live. Your show has the microphone.');
      case 'closed':
        return off('The microphone is not open yet. Allow it, then try again.');
      case 'unavailable':
        return off('This needs the newest version of the app.');
      default: {
        const said = typeof refused.error === 'string' && refused.error.trim() ? refused.error.trim() : null;
        return off(said ? `Your earphones would not play it: ${said}.` : 'Your earphones would not play it. Try again.');
      }
    }
  }
  if (!available) return off('Opens with the microphone.');
  // Leaving a screen closes its microphone, and the monitor with it.
  // That is the screen doing its job, not something that happened to
  // the artist, so coming back does not greet them with "Turned off:
  // the microphone was closed" (Korey's screenshot, 1 Dec). Reasons
  // they can act on, like earphones pulled out, are still said.
  const why = typeof stoppedBecause === 'string' ? stoppedBecause.trim() : '';
  if (why && !ROUTINE_STOPS.includes(why)) return off(`Turned off: ${why}.`);
  return off('Hear your voice in your earphones, with your settings on it.');
}
