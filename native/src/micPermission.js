// Asking Android for the microphone.
//
// ── THE BUG THIS FIXES ────────────────────────────────────────
// Korey, 30 Nov: "On Kit check the audio signal indicator does not show
// signs audio is entering."
//
// Nothing in the app ever asked for the microphone. RECORD_AUDIO is
// declared in app.json, and since Android 6 a declaration is not a
// grant: the app has to ask at runtime, once, and the person has to say
// yes. The camera was asked for (expo-camera's hook); the microphone
// never was.
//
// A show still had sound, which is why this went unseen: LiveKit's own
// microphone track goes through react-native-webrtc, and that library
// asks for the permission itself inside getUserMedia. The meter added on
// 8 November opens the microphone a different way (AudioRecord, in
// LoudInputMeter.kt) and nothing on that path asks. Its own comment said
// "the permission, which the screen asks for". No screen did.
//
// So on a fresh install the standalone capture could never open, and
// the row sat at "Listening for your voice" or went to a failure that
// named a permission nobody had been offered.
//
// PermissionsAndroid is React Native's own, so this adds no dependency.
// On an iPhone the system asks by itself the first time a capture
// opens, and there is no standalone meter there yet, so this answers
// 'granted' and stays out of the way.
import { PermissionsAndroid, Platform, Linking } from 'react-native';

export const MIC_GRANTED = 'granted';
/** Refused this time. Asking again will show the system prompt again. */
export const MIC_DENIED = 'denied';
/** Refused with "don't ask again", or refused twice: only the phone's own settings can change it now. */
export const MIC_BLOCKED = 'blocked';

const WHY = {
  title: 'Microphone',
  message: 'Loudentify uses the microphone for your show\'s sound, and to check your level before you go live.',
  buttonPositive: 'Continue',
};

/** Is the microphone already allowed? Never shows a prompt. */
export async function micPermissionState() {
  if (Platform.OS !== 'android') return MIC_GRANTED;
  try {
    const ok = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    return ok ? MIC_GRANTED : MIC_DENIED;
  } catch {
    return MIC_DENIED;
  }
}

/**
 * Make sure the microphone is allowed, asking if it is not.
 *
 * Returns one of the three states above. Never throws: a permission
 * that cannot be asked for is a thing to say on the screen.
 */
export async function ensureMicPermission() {
  if (Platform.OS !== 'android') return MIC_GRANTED;
  try {
    if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) return MIC_GRANTED;
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, WHY);
    if (r === PermissionsAndroid.RESULTS.GRANTED) return MIC_GRANTED;
    if (r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return MIC_BLOCKED;
    return MIC_DENIED;
  } catch {
    return MIC_DENIED;
  }
}

/** Open this app's page in the phone's settings, which is the only way out of MIC_BLOCKED. */
export function openAppSettings() {
  return Linking.openSettings().catch(() => {});
}

/**
 * What to say, and what the button should do.
 *
 * `kind: 'permission'` is what a screen looks for to offer the button;
 * `settings` says whether that button has to leave the app.
 */
export function describeMicPermission(state) {
  if (state === MIC_GRANTED) return null;
  if (state === MIC_BLOCKED) {
    return {
      kind: 'permission',
      settings: true,
      line: 'The microphone is switched off for Loudentify.',
      action: 'Turn it on in your phone\'s settings',
      button: 'Open settings',
    };
  }
  return {
    kind: 'permission',
    settings: false,
    line: 'Loudentify needs the microphone to hear you.',
    action: 'Allow it to check your level',
    button: 'Allow microphone',
  };
}
