// native/src/ui/Float.js — buttons that float and glow instead of sitting
// on a filled pill.
//
// Korey, 1 Jan 2027: "Let buttons be floating and have no background.
// Animate the float to simulate how the habitat under the sea would float
// or move in the ocean ... use a glow and use colors to differentiate."
//
// FloatPressable is a drop-in Pressable that drifts. glow() is the style
// that replaces a fill: light around the edge and just inside it, in the
// colour of what the button does.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet } from 'react-native';

/** What each colour means, so the same action is the same colour everywhere. */
export const TONE = {
  teal: '#2ec4b6',      // the way forward
  orange: '#ff9f1c',    // money and reminders
  red: '#e71d36',       // ending, deleting, reporting
  blue: '#3d8bfd',      // sharing
  violet: '#9b6dff',    // talking
  porcelain: '#fdfffc', // plain actions on a dark screen
  ink: '#123f57',       // plain actions on a light screen
};

/** Whether what a button sits on is dark. Screen, Card and Sheet say; bare video views are dark. */
export const SurfaceDark = createContext(true);
export const useSurfaceDark = () => useContext(SurfaceDark);

const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** No fill: a halo outside, a wash of light inside, and a faint edge for phones too old to draw either. */
export function glow(tone = 'teal', { radius = 14, strong = false } = {}) {
  const c = TONE[tone] || tone;
  return {
    backgroundColor: 'transparent',
    borderRadius: radius,
    borderWidth: 1,
    borderColor: rgba(c, strong ? 0.75 : 0.4),
    boxShadow: `0px 0px ${strong ? 18 : 12}px 0px ${rgba(c, strong ? 0.6 : 0.4)}, inset 0px 0px ${strong ? 18 : 12}px 0px ${rgba(c, strong ? 0.55 : 0.32)}`,
  };
}

/** Words over a moving picture need their own shadow once the pill is gone. */
export const overPicture = { textShadowColor: 'rgba(1,22,39,0.95)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 1 } };

let reduceMotion = false;
AccessibilityInfo?.isReduceMotionEnabled?.().then((v) => { reduceMotion = v; }).catch(() => {});

// Twelve points round an uneven loop: up and down most, a little sideways,
// a slight lean, like something held by water.
const STEPS = Array.from({ length: 13 }, (_, i) => i / 12);
const wave = (amp, phase, turns = 1) => STEPS.map((t) => amp * Math.sin(2 * Math.PI * (t * turns + phase)));

/** The drift for one button. Each gets its own speed and starting point so they never move together. */
export function useDrift(still = false) {
  const t = useRef(new Animated.Value(0)).current;
  const seed = useRef({ phase: Math.random(), ms: 4600 + Math.random() * 2600 }).current;

  useEffect(() => {
    if (still || reduceMotion) return undefined;
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: seed.ms, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t, seed, still]);

  if (still) return [];
  const p = seed.phase;
  return [
    { translateY: t.interpolate({ inputRange: STEPS, outputRange: wave(3, p) }) },
    { translateX: t.interpolate({ inputRange: STEPS, outputRange: wave(1.4, p + 0.25, 2) }) },
    { rotate: t.interpolate({ inputRange: STEPS, outputRange: wave(0.6, p + 0.4).map((d) => `${d}deg`) }) },
  ];
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A Pressable that floats. Takes the same props, `style` as a function included. */
export function FloatPressable({ style, still = false, onPressIn, onPressOut, ...rest }) {
  const [pressed, setPressed] = useState(false);
  const drift = useDrift(still);
  const flat = StyleSheet.flatten(typeof style === 'function' ? style({ pressed }) : style) || {};
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => { setPressed(true); onPressIn?.(e); }}
      onPressOut={(e) => { setPressed(false); onPressOut?.(e); }}
      style={[flat, { transform: [...drift, ...(flat.transform || []), ...(pressed ? [{ scale: 0.96 }] : [])] }]}
    />
  );
}
