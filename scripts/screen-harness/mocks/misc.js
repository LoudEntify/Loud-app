export const API_BASE = ''; export const API_HOST = ''; export const SUPABASE_URL = 'x'; export const SUPABASE_ANON_KEY = 'x';
export const MIC_GRANTED = 'granted'; export const MIC_DENIED = 'denied'; export const MIC_BLOCKED = 'blocked';
export const micPermissionState = async () => (globalThis.__phone?.micDenied ? 'denied' : 'granted');
export const ensureMicPermission = async () => (globalThis.__phone?.micDenied ? 'denied' : 'granted');
export const openAppSettings = async () => {};
export const describeMicPermission = (s) => ({ kind: 'permission', line: 'The microphone is not allowed yet.', action: 'Allow it', button: 'Allow the microphone' });
export const fetchTrack = async ({ id }) => (globalThis.__phone?.trackGone ? { ok: false, reason: 'That track is no longer in your library.' } : { ok: true, path: `file:///${id}` });
export const clearTrackCache = async () => {};
