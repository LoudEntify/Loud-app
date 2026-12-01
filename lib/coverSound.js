// lib/coverSound.js — which cover video has its sound on.
//
// A cover video plays silently until someone asks to hear it (Korey,
// 1 Dec: "with mute and unmute icon"). Only one may be heard at a time:
// turning one on turns the last one off, and a cover that leaves the
// screen gives the sound up. Nothing here but a value and its
// listeners, so it runs in Node and both the app and the website use it.

export function createCoverSound() {
  let on = null;                    // the key of the cover being heard, or null
  const listeners = new Set();
  const tell = () => listeners.forEach((fn) => { try { fn(on); } catch { /* a listener must not break the rest */ } });
  return {
    get: () => on,
    isOn: (key) => Boolean(key) && on === key,
    /** Turn this cover's sound on or off. Returns whether it is now on. */
    toggle(key) {
      if (!key) return false;
      on = on === key ? null : key;
      tell();
      return on === key;
    },
    /** This cover has left the screen or stopped: if it had the sound, nobody has now. */
    release(key) { if (key && on === key) { on = null; tell(); } },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

export const coverSound = createCoverSound();
