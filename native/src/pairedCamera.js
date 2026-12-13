// The app's one paired camera, wired to the real phone.
//
// src/pairedCameraController.js is the machine; this hands it the API,
// the capturer and the device's storage, and gives screens a hook.
//
// The credential is kept in AsyncStorage so a device that has joined as
// a camera is still a camera after the app is closed: Korey asked that
// such a device show the camera view and nothing else, and a camera on
// a stand that forgets what it is when the screen locks is no use in a
// show. It is a pairing id and a secret for that one pairing, which the
// server can revoke; it is not a sign-in.
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanPairCode, credentialFrom, cameraLinkStep } from '@loud/lib/cameraLink.js';
import { remoteSteps, reportOf } from '@loud/lib/cameraRemote.js';
import { dollyCue } from '@loud/lib/techniques.js';
import { flipOverrideFor } from '@loud/lib/camera/facing.js';
import { api } from './api';
import { CameraSession } from './cameraSession';
import { createPairedCamera } from './pairedCameraController';

const KEY = 'loud.pairedCamera.v1';

const storage = {
  get: async () => { const raw = await AsyncStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; },
  set: (credential) => AsyncStorage.setItem(KEY, JSON.stringify(credential)),
  clear: () => AsyncStorage.removeItem(KEY),
};

// One for the whole app. A phone has one camera to give.
export const pairedCamera = createPairedCamera({
  api,
  makeSession: (options) => new CameraSession(options),
  storage,
  rules: { cleanPairCode, credentialFrom, cameraLinkStep, remoteSteps, reportOf, dollyCue },
  flipFor: flipOverrideFor,
});

/** Is this device set up as a camera? Read straight from storage, for the app's first screen. */
export async function deviceIsCamera() {
  try { const c = await storage.get(); return Boolean(c?.pairingId && c?.deviceSecret); } catch { return false; }
}

/** The paired camera's state, live. `resume` picks up a camera the app was closed on. */
export function usePairedCamera({ resume = false } = {}) {
  const state = useSyncExternalStore(pairedCamera.subscribe, pairedCamera.get, pairedCamera.get);
  useEffect(() => { if (resume) pairedCamera.resume(); }, [resume]);
  return state;
}
