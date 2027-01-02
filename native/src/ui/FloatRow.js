// native/src/ui/FloatRow.js — a row of buttons that scrolls sideways.
//
// Korey, 2 Jan 2027: "The button should float within an invisible frame
// that does not amputate any side of the button", and "All buttons that
// extend outside the frame of the app left to right should be scrollable".
//
// A ScrollView clips whatever reaches its edge, which cut the glow off
// every button and drew a box round the row. So the row is given room all
// round for the glow and the drift, and takes that room back with a
// negative margin so the page keeps its spacing. A small arrow shows while
// there is more to see.
import { useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from './Text';
import { useSurfaceDark } from './Float';
import { color, face, space } from './tokens';

/** How far a glow reaches past its button, with the drift on top. */
export const GLOW_ROOM = 20;

/**
 * `edge` is the page's side padding. `bleed` is true when the row sits
 * inside that padding and should still run to the edge of the glass.
 */
export function FloatRow({ children, gap = space.sm, edge = space.screenEdge, bleed = true, style, contentContainerStyle, ...rest }) {
  const dark = useSurfaceDark();
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [x, setX] = useState(0);
  const more = content > box + 4 && x < content - box - 8;

  return (
    <View style={[{ marginHorizontal: bleed ? -edge : 0, marginVertical: -GLOW_ROOM / 2 }, style]}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        onLayout={(e) => setBox(e.nativeEvent.layout.width)}
        onContentSizeChange={(w) => setContent(w)}
        onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}
        style={{ flexGrow: 0 }}
        contentContainerStyle={[{ gap, alignItems: 'center', paddingHorizontal: Math.max(edge, GLOW_ROOM), paddingVertical: GLOW_ROOM }, contentContainerStyle]}
        {...rest}
      >
        {children}
      </ScrollView>
      {more ? (
        <View pointerEvents="none" style={{ position: 'absolute', right: 2, top: 0, bottom: 0, justifyContent: 'center' }}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 26, color: dark ? color.porcelain : color.ink }}>›</Text>
        </View>
      ) : null}
    </View>
  );
}
