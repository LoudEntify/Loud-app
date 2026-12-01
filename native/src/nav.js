// Going back, properly.
//
// Korey, 1 Dec, from a real device: "when I select audio settings from
// Kit check or show, and I press back, it should take me back to where
// I was coming from."
//
// Almost every settings screen went "back" with router.push('/settings').
// That is not back, it is forward to a fixed place: from kit check into
// Audio and "back" landed on the Settings list, with kit check buried
// underneath and a new copy of Settings added to the pile each time.
//
// Back now means back: return to whatever screen opened this one. The
// place named is only used when there is nothing to go back to, which
// happens when the app was opened straight onto a screen by a link.
import { router } from 'expo-router';

export function goBack(fallback = '/discover') {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
