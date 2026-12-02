// How a screen gets out of the keyboard's way.
//
// Every screen with a field used `behavior={Platform.OS === 'ios' ?
// 'padding' : undefined}`, and undefined means KeyboardAvoidingView does
// nothing at all. On iOS the sheet rose; on Android the keyboard opened
// straight over the login form and an artist typing a password could not
// see the field they were typing into.
//
// 'height' is the Android answer, and it only works if the window itself
// resizes — so app.json pins android.softwareKeyboardLayoutMode to
// "resize" rather than leaving it to a default that could change. With
// "pan" the window slides AND the view shrinks, and the form jumps twice.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Keyboard } from 'react-native';
import { keyboardCover } from '@loud/lib/keyboardSpace.js';

export const KEYBOARD_BEHAVIOR = Platform.OS === 'ios' ? 'padding' : 'height';

// The sheets sit at the bottom of a full-bleed dark screen, so there is
// no header for the keyboard to measure against and no offset to add.
export const KEYBOARD_OFFSET = 0;

// ── EDGE TO EDGE: THE WINDOW NO LONGER SHRINKS ────────────────
// Korey, 2 Dec, Android 17: "Keyboard covers chat box and any typing
// box." The note above was written when Android shrank the window for
// the keyboard. An app drawn edge to edge is not shrunk any more: the
// keyboard is laid over it. The console's chat box and every sheet with
// a field in it had nothing to move them, and sat under the keyboard.
//
// useKeyboardCover gives a part of the screen the number of points the
// keyboard covers of it, worked out from where the keyboard's top edge
// is (lib/keyboardSpace.js), so it is nought on a phone that still
// shrinks the window. Put `ref` and `onLayout` on the view that should
// stay clear, and use `cover` as its bottom PADDING or to lift what is
// inside it. Not as a margin: a margin moves the view that is being
// measured, and the sum would chase itself.

export function useKeyboardCover() {
  const ref = useRef(null);
  const top = useRef(null);          // the keyboard's top edge on screen, or null
  const [cover, setCover] = useState(0);

  const measure = useCallback(() => {
    const y = top.current;
    if (y == null) { setCover(0); return; }
    const node = ref.current;
    if (!node?.measureInWindow) return;
    node.measureInWindow((x, viewY, w, h) => {
      if (top.current == null) { setCover(0); return; }
      const c = keyboardCover((Number(viewY) || 0) + (Number(h) || 0), top.current);
      setCover((was) => (Math.abs(was - c) < 2 ? was : c));
    });
  }, []);

  useEffect(() => {
    const show = (e) => { top.current = e?.endCoordinates?.screenY ?? null; measure(); };
    const hide = () => { top.current = null; setCover(0); };
    const subs = [
      Keyboard.addListener('keyboardDidShow', show),
      Keyboard.addListener('keyboardDidHide', hide),
      Keyboard.addListener('keyboardWillShow', show),
      Keyboard.addListener('keyboardWillHide', hide),
      Keyboard.addListener('keyboardDidChangeFrame', show),
    ];
    return () => subs.forEach((s) => s?.remove?.());
  }, [measure]);

  return { ref, cover, onLayout: measure };
}
