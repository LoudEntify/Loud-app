// native/src/ui/Text.js — every word in the app goes through here.
//
// Korey, 2 Jan 2027: "Rather than text showing morphed where the
// resolution seems unfavourable, make the page dynamic in such a way that
// every artefact resizes to fall in frame."
//
// Three things do that:
//   · on a phone narrower than the boards were drawn for (390), type
//     shrinks in step with it;
//   · the phone's large-text setting is honoured, but only so far, so a
//     button's words stay inside the button;
//   · a line that must stay on one line shrinks a little to fit before it
//     is cut short.
import { Text as RNText, TextInput as RNTextInput, StyleSheet, useWindowDimensions } from 'react-native';

export const DESIGN_WIDTH = 390;
export const MAX_FONT_GROWTH = 1.15;

export const fitScale = (width) => Math.min(1, Math.max(0.85, (width || DESIGN_WIDTH) / DESIGN_WIDTH));

function fitted(style, scale) {
  if (scale === 1) return style;
  const flat = StyleSheet.flatten(style);
  if (!flat?.fontSize) return style;
  return [style, {
    fontSize: Math.round(flat.fontSize * scale * 10) / 10,
    ...(flat.lineHeight ? { lineHeight: Math.round(flat.lineHeight * scale) } : null),
  }];
}

export function Text({ style, numberOfLines, ...rest }) {
  const { width } = useWindowDimensions();
  return (
    <RNText
      maxFontSizeMultiplier={MAX_FONT_GROWTH}
      {...(numberOfLines === 1 ? { adjustsFontSizeToFit: true, minimumFontScale: 0.8 } : null)}
      {...rest}
      numberOfLines={numberOfLines}
      style={fitted(style, fitScale(width))}
    />
  );
}

export function TextInput({ style, ...rest }) {
  const { width } = useWindowDimensions();
  return <RNTextInput maxFontSizeMultiplier={MAX_FONT_GROWTH} {...rest} style={fitted(style, fitScale(width))} />;
}
