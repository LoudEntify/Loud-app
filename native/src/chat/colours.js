// A colour for each name in the chat. Pure, so it can be tested.
// DARK is read on ink and over video; LIGHT on porcelain. Every one is at
// least 4.5:1 against its background (tests/native-polish.test.mjs).
export const DARK_NAMES = ['#2ec4b6', '#ff9f1c', '#ff7b8a', '#7bc8ff', '#c3a6ff', '#8ee06b', '#ffd93d', '#ff8fd8'];
export const LIGHT_NAMES = ['#0a6b62', '#8a4b00', '#b0102a', '#0b5c99', '#5b34b8', '#2f6b12', '#6e5a00', '#9c1c74'];

export function nameColour(name, dark = true) {
  const set = dark ? DARK_NAMES : LIGHT_NAMES;
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return set[h % set.length];
}
