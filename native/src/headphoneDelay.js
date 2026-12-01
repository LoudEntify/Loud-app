// The headphone delay this phone measured, kept and handed to the mixer.
//
// ── WHAT WAS MISSING ──────────────────────────────────────────
// The delay check measured a number, showed a sentence about it
// ("Corrected 86 ms of delay") and stopped. The number was held in the
// state of one screen. Leaving the screen lost it, and nothing had ever
// read it: the sentence was not true.
//
// This is the other half. An accepted measurement is kept on the phone,
// and src/backingTrack.js puts it in every message to the native mixer,
// which mixes the track into the broadcast that far behind what the
// artist hears (LoudBackingTrack.kt). That is what lines the voice up
// with the track for viewers.
//
// ── WHY ON THE PHONE AND NOT ON THE ACCOUNT ───────────────────
// The delay belongs to this handset with these earphones. The same
// artist on a laptop with a cable has a different one, so a number that
// followed the account would be wrong everywhere but where it was
// measured. AsyncStorage is already in this app.
//
// A module-level store rather than component state, for the reason
// src/backingTrackHost.js gives: the mixer outlives every screen, so
// what it is told must not depend on which screen is open.
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { delayRecord, usableDelayMs } from '@loud/lib/audio/sync.js';

const KEY = 'loud.headphoneDelay.v1';

let record = null;
let loaded = false;
let loading = null;
let version = 0;
const listeners = new Set();
const changed = () => { version += 1; listeners.forEach((fn) => { try { fn(); } catch { /* a listener must not break the store */ } }); };

export const subscribeHeadphoneDelay = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getHeadphoneDelayVersion = () => version;
export const getHeadphoneDelay = () => record;

/** The delay to apply right now, in milliseconds. Zero until one has been measured. */
export const headphoneDelayMs = () => usableDelayMs(record);

/** Read what was stored. Safe to call from anywhere, any number of times. */
export function loadHeadphoneDelay() {
  if (loaded) return Promise.resolve(record);
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        // Anything that is not a well-formed record is treated as "not
        // measured": a corrupted value must never move the track.
        record = parsed && Number.isFinite(Number(parsed.ms)) ? { ms: Number(parsed.ms), at: Number(parsed.at) || null } : null;
      } catch {
        record = null;
      }
      loaded = true;
      loading = null;
      changed();
      return record;
    })();
  }
  return loading;
}

/**
 * Keep a run's result. Returns the record that was kept, or null when
 * the run was not accepted — in which case whatever was stored before
 * stays, because a failed re-run is not evidence the old number was
 * wrong.
 */
export async function saveHeadphoneDelay(result, nowMs = Date.now()) {
  const next = delayRecord(result, nowMs);
  if (!next) return null;
  record = next;
  loaded = true;
  changed();
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); } catch { /* it still applies for this session */ }
  return next;
}

/**
 * Put back a measurement that was kept in a saved kit check setup
 * (lib/kitSetup.js). It is the same number this device measured before,
 * for the earphones the setup was saved with, so it is as good as it
 * was then. Anything that is not a well-formed record changes nothing.
 */
export async function restoreHeadphoneDelay(saved) {
  const ms = Number(saved?.ms);
  if (!saved || !Number.isFinite(ms) || ms < 0) return null;
  const next = { ms: Math.round(usableDelayMs({ ms })), at: Number.isFinite(Number(saved.at)) ? Number(saved.at) : null };
  record = next;
  loaded = true;
  changed();
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); } catch { /* it still applies for this session */ }
  return next;
}

/** Forget the measurement: new earphones, or a number the artist does not trust. */
export async function clearHeadphoneDelay() {
  record = null;
  loaded = true;
  changed();
  try { await AsyncStorage.removeItem(KEY); } catch { /* already gone as far as this session goes */ }
}

/** The stored record, live. Loads it on first use. */
export function useHeadphoneDelay() {
  useSyncExternalStore(subscribeHeadphoneDelay, getHeadphoneDelayVersion, getHeadphoneDelayVersion);
  useEffect(() => { loadHeadphoneDelay(); }, []);
  return record;
}
