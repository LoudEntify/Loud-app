// Saved kit check setups, kept on this device.
//
// lib/kitSetup.js holds the shape and the rules and says why a setup
// belongs to the device rather than the account. This is the storage:
// one list in AsyncStorage, read once, with every change written back
// whole. A dozen small records, so there is nothing to be clever about.
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { normaliseSetups, addSetup, renameSetup, removeSetup, newSetup } from '@loud/lib/kitSetup.js';

const KEY = 'loud.kitSetups.v1';

let list = [];
let loaded = false;
let loading = null;
let version = 0;
const listeners = new Set();
const changed = () => { version += 1; listeners.forEach((fn) => { try { fn(); } catch { /* a listener must not break the store */ } }); };

export const subscribeKitSetups = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getKitSetupsVersion = () => version;
export const getKitSetups = () => list;

export function loadKitSetups() {
  if (loaded) return Promise.resolve(list);
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        list = normaliseSetups(raw ? JSON.parse(raw) : []);
      } catch {
        // An unreadable list is an empty one. It is never a reason to
        // stop an artist getting into kit check.
        list = [];
      }
      loaded = true;
      loading = null;
      changed();
      return list;
    })();
  }
  return loading;
}

/**
 * Write the list. Resolves true when it reached storage. The list in
 * memory changes either way, so the screen is right for this session;
 * the caller says so when the write failed, because "saved" must mean
 * it will be there next time.
 */
async function put(next) {
  list = next;
  loaded = true;
  changed();
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); return true; } catch { return false; }
}

/**
 * Save what kit check holds now under `name`.
 * Resolves { ok, setup, kept } or { ok: false, error }.
 */
export async function saveKitSetup({ name, camera, cameras, sound, track, headphones, delay }) {
  await loadKitSetups();
  const setup = newSetup({ id: Crypto.randomUUID(), name, nowMs: Date.now(), camera, cameras, sound, track, headphones, delay });
  if (!setup) return { ok: false, error: 'Give this setup a name first.' };
  const kept = await put(addSetup(list, setup));
  return { ok: true, setup, kept };
}

export async function renameKitSetup(id, name) {
  await loadKitSetups();
  return put(renameSetup(list, id, name));
}

export async function deleteKitSetup(id) {
  await loadKitSetups();
  return put(removeSetup(list, id));
}

/** The saved setups, live, newest first. `ready` is false until the first read is back. */
export function useKitSetups() {
  useSyncExternalStore(subscribeKitSetups, getKitSetupsVersion, getKitSetupsVersion);
  useEffect(() => { loadKitSetups(); }, []);
  return { setups: list, ready: loaded };
}
