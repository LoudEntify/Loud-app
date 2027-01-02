// native/src/ui/SystemBar.js — the phone's own back/home/recents panel.
//
// Korey, 2 Jan 2027: "Make the phone's menu and back buttons panel at the
// bottom of the screen transparent from the very launch of the app till
// every journey in it, and also make it minimise after a short while, and
// be callable/appear when a user swipes from the bottom frame up."
//
// Transparent from launch is app.json (expo-navigation-bar, contrast off).
// This file tucks the panel away a few seconds after opening and again
// whenever the app comes back or the keyboard closes. While it is hidden,
// Android's own swipe up from the bottom edge brings it back for a moment
// and then puts it away.
//
// An iPhone has no such panel, and a build without the module does nothing.
import { useEffect } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';

let bar = null;
try { bar = require('expo-navigation-bar'); } catch { /* not in this build */ }

export const HIDE_AFTER_MS = 2500;
const android = Platform.OS === 'android';

const tuck = () => { try { bar?.NavigationBar?.setHidden(true); } catch { /* the window has gone */ } };

/** Used once, by the root layout. */
export function useTuckedSystemBar() {
  useEffect(() => {
    if (!android || !bar) return undefined;
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(tuck, HIDE_AFTER_MS); };
    soon();
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') soon(); });
    const keys = Keyboard.addListener('keyboardDidHide', soon);
    return () => { clearTimeout(timer); app.remove(); keys.remove(); };
  }, []);
}

/** Light buttons over a dark screen, dark buttons over a light one. */
export function systemBarFor(dark) {
  if (!android) return;
  try { bar?.NavigationBar?.setStyle(dark ? 'light' : 'dark'); } catch { /* not in this build */ }
}
