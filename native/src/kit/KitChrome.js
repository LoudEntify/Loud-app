// The furniture every kit check step shares: the header with its
// progress bar, the panel words sit on, the mark a step earns, and the
// Previous / Next row.
//
// Kit check draws over the artist's own camera (src/kit/KitCanvas.js),
// so everything here is porcelain on ink at a strength that reads over
// a moving picture, and every control is at least 44 high.
import { View, Text, Pressable, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, space, face, size, Icon } from '../ui';
import { stepLabel, progressSegments, isFirstStep } from '@loud/lib/kitSteps.js';

export const INK_PANEL = 'rgba(1,22,39,0.9)';
export const INK_CONTROL = 'rgba(1,22,39,0.6)';
export const LINE = 'rgba(253,255,252,0.2)';
export const SOFT = '#dbe5ec';

const bold = { fontFamily: face.bold, fontWeight: '700', color: color.porcelain };
const plain = { fontFamily: face.regular, fontWeight: '400', color: color.porcelain };
export const kitText = {
  title: { ...bold, fontSize: 22 },
  heading: { ...bold, fontSize: 19 },
  body: { ...plain, fontSize: 17 },
  small: { ...plain, fontSize: 15, color: SOFT },
};

/** ok, checking, warn or stop, as a round badge. The green tick Korey asked for is `ok`. */
export function Mark({ mark = 'checking', size: px = 28 }) {
  const look = {
    ok: { bg: color.teal, fg: color.ink, Glyph: Icon.Check, label: 'Done' },
    checking: { bg: 'rgba(253,255,252,0.22)', fg: color.porcelain, Glyph: Icon.Refresh, label: 'Checking' },
    warn: { bg: color.orange, fg: color.ink, Glyph: Icon.Warning, label: 'Needs a look' },
    stop: { bg: color.red, fg: color.white, Glyph: Icon.Warning, label: 'Needed before you go live' },
  }[mark] || { bg: 'rgba(253,255,252,0.22)', fg: color.porcelain, Glyph: Icon.Refresh, label: 'Checking' };
  const { Glyph } = look;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={look.label}
      testID={`kit-mark-${mark}`}
      style={{ width: px, height: px, borderRadius: px / 2, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center' }}
    >
      <Glyph size={Math.round(px * 0.68)} color={look.fg} />
    </View>
  );
}

/** A mark with the line it earned beside it. */
export function MarkLine({ mark, line, testID }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} testID={testID}>
      <Mark mark={mark} />
      <Text style={[kitText.body, { flex: 1 }]} accessibilityLiveRegion="polite">{line}</Text>
    </View>
  );
}

/** The close button, the step's name, "Step n of 6", and the six-segment bar. */
export function KitHeader({ stepKey, title, sub, onClose, closeLabel = 'Close kit check', bar = true }) {
  const insets = useSafeAreaInsets();
  const segments = progressSegments(stepKey);
  return (
    <View style={{ paddingTop: Math.max(insets.top, 16) + 8, paddingHorizontal: space.screenEdge, gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          testID="kit-close"
          style={({ pressed }) => ({ width: size.touch, height: size.touch, borderRadius: size.touch / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: INK_CONTROL, borderWidth: 1, borderColor: 'rgba(253,255,252,0.5)', opacity: pressed ? 0.85 : 1 })}
        >
          <Icon.Close size={20} color={color.porcelain} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={kitText.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
          <Text style={kitText.small} numberOfLines={1}>{sub ?? stepLabel(stepKey)}</Text>
        </View>
      </View>
      {bar ? (
        <View style={{ flexDirection: 'row', gap: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {segments.map((s, i) => (
            <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: s === 'done' ? color.teal : s === 'here' ? color.porcelain : 'rgba(253,255,252,0.3)' }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Where a step's content goes: between the header and the footer,
 * sitting at the bottom so the picture shows above it. On a small phone
 * a tall step scrolls rather than pushing Previous and Next off the
 * screen, which must never happen: they are the way through.
 */
export function StepArea({ children }) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1, paddingTop: 12 }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

/** The panel words and controls sit on, on the steps where the picture is dimmed. */
export function Panel({ children, style, testID }) {
  return (
    <View
      testID={testID}
      style={[{ marginHorizontal: 12, padding: space.l, borderRadius: 20, backgroundColor: INK_PANEL, borderWidth: 1, borderColor: LINE, gap: space.l }, style]}
    >
      {children}
    </View>
  );
}

/**
 * A pill button for over the picture. `kind`:
 *   solid    porcelain, ink text: the chosen one of a pair
 *   outline  clear with a porcelain edge: everything else
 *   go       teal, ink text: the way forward
 */
export function Pill({ children, onPress, kind = 'outline', disabled = false, height = 48, style, testID, accessibilityLabel, selected }) {
  const look = {
    solid: { bg: color.porcelain, fg: color.ink, border: color.porcelain },
    outline: { bg: INK_CONTROL, fg: color.porcelain, border: 'rgba(253,255,252,0.6)' },
    go: { bg: color.teal, fg: color.ink, border: color.teal },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [{
        height, minWidth: size.touch, paddingHorizontal: 16, borderRadius: height / 2,
        alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8,
        backgroundColor: look.bg, borderWidth: 1, borderColor: look.border,
        opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
      }, style]}
    >
      {typeof children === 'string'
        ? <Text numberOfLines={1} style={{ fontFamily: kind === 'outline' ? face.regular : face.bold, fontWeight: kind === 'outline' ? '400' : '700', fontSize: 17, color: look.fg }}>{children}</Text>
        : children}
    </Pressable>
  );
}

/**
 * Previous and Next. Previous is there on every step and simply does
 * nothing on the first, drawn faint, so the row never jumps about.
 * Next is never held back: a warning is not a stop (lib/kitSteps.js).
 */
export function KitFooter({ stepKey, onPrevious, onNext, nextLabel = 'Next', right = null }) {
  const insets = useSafeAreaInsets();
  const first = isFirstStep(stepKey);
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 12, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 8) + 12 }}>
      <Pill onPress={onPrevious} disabled={first} height={52} style={{ flex: 1 }} testID="kit-previous">Previous</Pill>
      {right ?? <Pill kind="go" onPress={onNext} height={52} style={{ flex: 1 }} testID="kit-next">{nextLabel}</Pill>}
    </View>
  );
}
