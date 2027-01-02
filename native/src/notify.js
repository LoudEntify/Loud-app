// native/src/notify.js — messages arriving: the sound, the dot, and the
// phone's own notification.
//
// The phone's settings decide whether anything sounds: the app makes one
// Android channel called Messages, which can be switched off there like
// any other app's. While the app is open (or not yet closed by the phone)
// it asks the server how many are unread and says so itself. Being told
// while the app is closed needs a push address, which Android only gives a
// build that carries Firebase's file (docs/NEEDS_KOREY.md).
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { api } from './api';

// A build made before this piece has no notifications in it.
let Notifications = null;
try { Notifications = require('expo-notifications'); } catch { /* not in this build */ }

const CHECK_MS = 20000;
let unread = 0;
let token = null;
const listeners = new Set();
const tell = (n) => { unread = n; listeners.forEach((f) => f(n)); };

export function useUnread() {
  const [n, setN] = useState(unread);
  useEffect(() => { listeners.add(setN); setN(unread); return () => { listeners.delete(setN); }; }, []);
  return n;
}

async function prepare(accessToken) {
  if (!Notifications) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages', importance: Notifications.AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 200, 120, 200],
      });
    }
    const asked = await Notifications.requestPermissionsAsync();
    if (!asked.granted) return;
    const out = await Notifications.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId });
    token = out?.data || null;
    if (token) await api('/api/push', { method: 'PUT', body: { token, platform: Platform.OS }, accessToken });
  } catch { /* no push address: the app still says so while it is running */ }
}

export async function forgetPush(accessToken) {
  if (token && accessToken) await api('/api/push', { method: 'DELETE', body: { token }, accessToken });
  token = null;
  tell(0);
}

/** Ask now, after a thread is read or a message arrives. */
export async function checkUnread(accessToken) {
  if (!accessToken) { tell(0); return; }
  const r = await api('/api/messages?unread=1', { accessToken });
  if (!r.ok) return;
  const next = r.data?.unread || 0;
  // Without a push address the server cannot ring the phone, so the app does.
  if (next > unread && !token && Notifications) {
    Notifications.scheduleNotificationAsync({
      content: { title: 'Loudentify', body: next === 1 ? 'You have a new message' : `You have ${next} new messages`, sound: 'default', data: { url: '/inbox?tab=messages' } },
      trigger: Platform.OS === 'android' ? { channelId: 'messages' } : null,
    }).catch(() => { /* notifications are switched off */ });
  }
  tell(next);
}

/** Once, at the top of the app. */
export function useMessageAlerts(accessToken) {
  useEffect(() => {
    if (!accessToken) { tell(0); return undefined; }
    prepare(accessToken).then(() => checkUnread(accessToken));
    const timer = setInterval(() => { if (AppState.currentState === 'active' || !token) checkUnread(accessToken); }, CHECK_MS);
    const opened = Notifications?.addNotificationResponseReceivedListener((r) => {
      const url = r?.notification?.request?.content?.data?.url;
      if (typeof url === 'string' && /^\/(messages\/[0-9a-f-]{36}|inbox\?tab=messages)$/i.test(url)) router.push(url);
    });
    const arrived = Notifications?.addNotificationReceivedListener(() => { checkUnread(accessToken); });
    return () => { clearInterval(timer); opened?.remove(); arrived?.remove(); };
  }, [accessToken]);
}
