// native/src/ui/Button.js — the four button kinds, and the chip.
//
// From DesignSystem.dc.html: 52 high, 26 radius, 18px bold, in four kinds.
//
//   main        teal gradient, ink text      the one main action on a screen
//   strong      ink gradient, porcelain text a serious action, or one on a dark screen
//   quiet       ink at 7%, ink text          everything secondary
//   destructive solid red, white text        ending, deleting, stopping
//
// Teal and orange are fills and never text on a light background: both come
// out near 2:1 against porcelain where 4.5:1 is needed. That rule is why
// `main` puts ink on teal rather than teal on porcelain, and it is enforced
// by tests/native-ui.test.mjs rather than left to memory.
import { cloneElement } from 'react';
import { Pressable, View, ActivityIndicator } from 'react-native';
import { Text } from './Text';
import { FloatPressable, glow, overPicture, useSurfaceDark } from './Float';
import { LinearGradient } from 'expo-linear-gradient';
import { color, button, gradient, surface, space, face } from './tokens';

// No fills: each kind is a colour of light, and the words are ink on a
// light screen and porcelain on a dark one.
const KINDS = {
  main: { tone: 'teal', strong: true },
  strong: { tone: 'blue', strong: true },
  quiet: { tone: 'ink' },
  quietDark: { tone: 'porcelain' },
  destructive: { tone: 'red', strong: true },
};

/**
 * @param kind     one of the five above
 * @param size     main | medium | small | chip | tiny (heights 52/44/40/36/28)
 * @param busy     shows a spinner in place of the label and blocks presses
 * @param icon     an element drawn before the label
 */
export function Button({
  children, onPress, kind = 'quiet', size = 'main', busy = false, disabled = false,
  icon = null, style, textStyle, testID, accessibilityLabel,
}) {
  const k = KINDS[kind] || KINDS.quiet;
  const s = button[size] || button.main;
  const off = disabled || busy;
  const onDark = useSurfaceDark() || kind === 'quietDark';
  const words = onDark ? color.porcelain : color.ink;

  const inner = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm }}>
      {busy
        ? <ActivityIndicator color={words} />
        : (<>
            {icon ? cloneElement(icon, icon.props?.color !== undefined ? { color: words } : { tint: words }) : null}
            <Text numberOfLines={1} style={[{ fontFamily: face.bold, fontSize: s.fontSize, fontWeight: '700', color: words }, onDark ? overPicture : null, textStyle]}>{children}</Text>
          </>)}
    </View>
  );

  const tone = kind === 'quiet' && onDark ? 'porcelain' : k.tone;
  const frame = {
    height: s.height,
    ...glow(tone, { radius: s.radius, strong: k.strong }),
    paddingHorizontal: size === 'tiny' ? 10 : size === 'chip' ? 16 : 18,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: off ? 0.5 : 1,
  };

  return (
    <FloatPressable
      still={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      disabled={off}
      onPress={onPress}
      // Same reasoning as Chip: the two small sizes are drawn under 44 and
      // reach it with hitSlop rather than growing and breaking the layout.
      hitSlop={s.height >= 44 ? undefined : { top: (44 - s.height) / 2, bottom: (44 - s.height) / 2, left: 2, right: 2 }}
      style={({ pressed }) => [frame, pressed && !off ? { opacity: 0.85 } : null, style]}
    >
      {inner}
    </FloatPressable>
  );
}

/**
 * A filter chip. Chosen is a 2px ink border on porcelain at 700; not chosen
 * is an ink-7% fill at 400. They behave as radio buttons or as independent
 * toggles depending on how the screen uses them, so the caller says which
 * with `role`.
 */
export function Chip({ children, selected = false, onPress, role = 'radio', dark = false, style, testID }) {
  const onDark = useSurfaceDark() || dark;
  return (
    <FloatPressable
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { selected } : { checked: selected }}
      testID={testID}
      onPress={onPress}
      // The board draws a chip 36 high, and nothing tappable may be under
      // 44x44. Both are satisfiable: the chip looks 36 and reaches 44 with
      // hitSlop, which costs nothing visually and is the difference between
      // a filter row a thumb can hit and one it cannot.
      hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
      style={({ pressed }) => [{
        height: button.chip.height,
        ...glow(selected ? 'teal' : (onDark ? 'porcelain' : 'ink'), { radius: button.chip.radius, strong: selected }),
        paddingHorizontal: 16,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: selected ? 2 : 1,
        opacity: pressed ? 0.85 : 1,
      }, style]}
    >
      <Text style={{ fontFamily: selected ? face.bold : face.regular, fontSize: button.chip.fontSize, fontWeight: selected ? '700' : '400', color: onDark ? color.porcelain : color.ink }}>
        {children}
      </Text>
    </FloatPressable>
  );
}

/** LIVE, VERSUS, SOON. A small curved square, 13px bold, wide letter-spacing. */
export function Badge({ kind = 'live', children, style }) {
  const look = {
    live: { bg: color.red, fg: color.white, text: 'LIVE' },
    versus: { bg: color.orange, fg: color.ink, text: 'VERSUS' },
    soon: { bg: 'rgba(1,22,39,0.75)', fg: color.porcelain, text: 'SOON' },
  }[kind] || { bg: 'rgba(1,22,39,0.75)', fg: color.porcelain, text: '' };
  return (
    <View style={[{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, backgroundColor: look.bg }, style]}>
      <Text style={{ fontFamily: face.bold, fontSize: 13, fontWeight: '700', letterSpacing: 1.3, color: look.fg }}>{children ?? look.text}</Text>
    </View>
  );
}

/** 52x32, 3px inset, 26px knob. Teal gradient when on. */
export function Toggle({ value, onValueChange, label, disabled = false, dark = false, testID }) {
  return (
    <Pressable
      testID={testID}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="switch"
      accessibilityState={{ checked: !!value, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onValueChange?.(!value)}
      style={{ width: 52, height: 32, borderRadius: 16, padding: 3, justifyContent: 'center', backgroundColor: value ? 'transparent' : dark ? 'rgba(253,255,252,0.24)' : 'rgba(1,22,39,0.18)', opacity: disabled ? 0.5 : 1, overflow: 'hidden' }}
    >
      {value ? (
        <LinearGradient
          colors={gradient.tealButton.colors}
          locations={gradient.tealButton.locations}
          start={gradient.tealButton.start}
          end={gradient.tealButton.end}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
      ) : null}
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: color.white, alignSelf: value ? 'flex-end' : 'flex-start' }} />
    </Pressable>
  );
}
