// How this device's own camera is set: which lens, how far zoomed,
// flipped or not, turned over or not.
//
// ── WHY THIS EXISTS ───────────────────────────────────────────
// Kit check step 1 lets an artist set their camera up. Until now the
// only thing they could choose there was front or back, and even that
// was forgotten when they left the screen: the show always opened on
// the back camera. A setting that does not survive to the show is a
// setting that lies.
//
// So the choice is kept here, on the device, and the show's own camera
// (src/ownCamera.js) reads it when it starts. What the artist framed in
// kit check is what goes out.
//
// On the device and not on the account, for the reason the headphone
// delay is (src/headphoneDelay.js): it describes this device's lens.
// The same artist's tablet has a different camera.
//
// A module-level store, like src/backingTrackHost.js: one answer for
// every screen, whichever is open.
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normaliseCameraPrefs, DEFAULT_CAMERA_PREFS } from '@loud/lib/kitSetup.js';

const KEY = 'loud.cameraPrefs.v1';

let prefs = DEFAULT_CAMERA_PREFS;
let loaded = false;
let loading = null;
let version = 0;
const listeners = new Set();
const changed = () => { version += 1; listeners.forEach((fn) => { try { fn(); } catch { /* a listener must not break the store */ } }); };

export const subscribeCameraPrefs = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getCameraPrefsVersion = () => version;
export const getCameraPrefs = () => prefs;

/** Read what was stored. Safe to call from anywhere, any number of times. */
export function loadCameraPrefs() {
  if (loaded) return Promise.resolve(prefs);
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        // Anything unreadable is the plain camera: back, 1x, as it comes.
        prefs = normaliseCameraPrefs(raw ? JSON.parse(raw) : null);
      } catch {
        prefs = DEFAULT_CAMERA_PREFS;
      }
      loaded = true;
      loading = null;
      changed();
      return prefs;
    })();
  }
  return loading;
}

/** Change some of it. Applies at once; the write to storage follows. */
export async function saveCameraPrefs(patch) {
  const next = normaliseCameraPrefs({ ...prefs, ...(patch || {}) });
  const same = next.facing === prefs.facing && next.zoom === prefs.zoom && next.flip === prefs.flip && next.turned === prefs.turned && next.fps === prefs.fps;
  if (same && loaded) return prefs;
  prefs = next;
  loaded = true;
  changed();
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); } catch { /* it still applies for this session */ }
  return next;
}

/** The stored prefs, live. Loads them on first use. `ready` is false until the first read is back. */
export function useCameraPrefs() {
  useSyncExternalStore(subscribeCameraPrefs, getCameraPrefsVersion, getCameraPrefsVersion);
  useEffect(() => { loadCameraPrefs(); }, []);
  return { prefs, ready: loaded };
}
