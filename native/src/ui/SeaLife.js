// native/src/ui/SeaLife.js — the water behind every page.
//
// Korey, 2 Jan 2027: "Can we have Sealife in an opaque background that
// blends into every page. It should not be distracting but should be
// noticeable if people pay attention ... Include the Loudentify whale
// swimming as the dominant animal."
//
// It is drawn behind everything a screen holds, never over it: very faint,
// slow, and out of the way of every tap. Video is never drawn over.
import { useEffect, useRef } from 'react';
import { View, Animated, Easing, Image, AccessibilityInfo, useWindowDimensions } from 'react-native';
import Svg, { Path, Circle, Ellipse, G } from 'react-native-svg';

const WHALE = require('../../assets/whale.png');
// The artwork's whale is ink, which vanishes on ink water: a pale one there.
const WHALE_ON_DARK = require('../../assets/whale-light.png');
const WHALE_RATIO = 480 / 490;

/** One value running 0 to 1 for ever, or standing still if motion is reduced. */
function useTide(ms, from = 0) {
  const t = useRef(new Animated.Value(from)).current;
  useEffect(() => {
    let loop = null;
    let gone = false;
    const run = (still) => {
      if (still || gone) return;
      loop = Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: ms * (1 - from), easing: Easing.linear, useNativeDriver: true }),
        Animated.loop(Animated.sequence([
          Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
          Animated.timing(t, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }),
        ])),
      ]);
      loop.start();
    };
    const ask = AccessibilityInfo?.isReduceMotionEnabled?.();
    if (ask) ask.then(run, () => run(false)); else run(false);
    return () => { gone = true; loop?.stop(); };
  }, [t, ms, from]);
  return t;
}

const BOB = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const bob = (t, amp, turns = 3) => t.interpolate({ inputRange: BOB, outputRange: BOB.map((p) => amp * Math.sin(2 * Math.PI * p * turns)) });

/** Across the screen from one side to the other, rising and falling. */
function Swimmer({ ms, from, top, width, screen, leftward = false, rise = 14, opacity, children }) {
  const t = useTide(ms, from);
  const a = -width - 20;
  const b = screen + 20;
  return (
    <Animated.View
      style={{
        position: 'absolute', left: 0, top, width, opacity,
        transform: [
          { translateX: t.interpolate({ inputRange: [0, 1], outputRange: leftward ? [b, a] : [a, b] }) },
          { translateY: bob(t, rise) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

const Fish = ({ w, fill, flip }) => (
  <Svg width={w} height={w * 0.5} viewBox="0 0 40 20" style={flip ? { transform: [{ scaleX: -1 }] } : null}>
    <Path fill={fill} d="M2 4 L10 9 C14 3 24 1 32 5 C36 7 39 9 39 10 C39 11 36 13 32 15 C24 19 14 17 10 11 L2 16 L5 10 Z" />
  </Svg>
);

const Jelly = ({ w, fill }) => (
  <Svg width={w} height={w * 1.6} viewBox="0 0 40 64">
    <Path fill={fill} d="M3 24 C3 10 11 2 20 2 C29 2 37 10 37 24 C31 21 28 27 24 24 C22 22 18 22 16 24 C12 27 9 21 3 24 Z" />
    <G stroke={fill} strokeWidth="1.6" fill="none" strokeLinecap="round">
      <Path d="M10 26 C7 36 14 40 9 52" />
      <Path d="M17 27 C20 38 13 46 17 62" />
      <Path d="M24 27 C21 40 28 44 24 58" />
      <Path d="M31 26 C34 36 27 40 32 50" />
    </G>
  </Svg>
);

const Turtle = ({ w, fill }) => (
  <Svg width={w} height={w * 0.7} viewBox="0 0 60 42">
    <G fill={fill}>
      <Ellipse cx="28" cy="21" rx="17" ry="12" />
      <Circle cx="50" cy="19" r="6" />
      <Path d="M34 11 C40 0 50 1 54 4 C47 6 43 10 41 15 Z" />
      <Path d="M34 31 C40 42 50 41 54 38 C47 36 43 32 41 27 Z" />
      <Path d="M15 13 L6 8 L13 19 Z" />
      <Path d="M15 29 L6 34 L13 23 Z" />
    </G>
  </Svg>
);

const Weed = ({ w, h, fill }) => (
  <Svg width={w} height={h} viewBox="0 0 100 200" preserveAspectRatio="none">
    <G stroke={fill} strokeLinecap="round" fill="none">
      <Path strokeWidth="7" d="M14 200 C0 160 34 130 14 96 C2 74 22 52 16 30" />
      <Path strokeWidth="5" d="M38 200 C54 170 24 150 40 118 C50 100 34 86 42 68" />
      <Path strokeWidth="4" d="M62 200 C52 180 74 166 64 142" />
    </G>
  </Svg>
);

export function SeaLife({ dark = false }) {
  const { width, height } = useWindowDimensions();
  const ink = dark ? '#7fd6ee' : '#0b5870';
  const whaleW = Math.min(width * 0.78, 420);
  const strength = dark ? 0.1 : 0.085;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' }}
      testID="sea-life"
    >
      <Swimmer ms={52000} from={0.38} top={height * 0.36} width={whaleW} screen={width} rise={26} opacity={dark ? 0.16 : 0.11}>
        <Image source={dark ? WHALE_ON_DARK : WHALE} style={{ width: whaleW, height: whaleW * WHALE_RATIO }} resizeMode="contain" />
      </Swimmer>
      <Swimmer ms={38000} from={0.2} top={height * 0.18} width={90} screen={width} leftward opacity={strength}>
        <View style={{ width: 90, height: 48 }}>
          <View style={{ position: 'absolute', left: 0, top: 8 }}><Fish w={34} fill={ink} flip /></View>
          <View style={{ position: 'absolute', left: 38, top: 0 }}><Fish w={26} fill={ink} flip /></View>
          <View style={{ position: 'absolute', left: 54, top: 26 }}><Fish w={30} fill={ink} flip /></View>
        </View>
      </Swimmer>
      <Swimmer ms={61000} from={0.7} top={height * 0.72} width={70} screen={width} rise={10} opacity={strength}>
        <Turtle w={70} fill={ink} />
      </Swimmer>
      <Swimmer ms={88000} from={0.75} top={height * 0.12} width={44} screen={width} leftward rise={34} opacity={strength}>
        <Jelly w={44} fill={ink} />
      </Swimmer>
      <View style={{ position: 'absolute', left: 0, bottom: 0, opacity: strength }}><Weed w={90} h={170} fill={ink} /></View>
      <View style={{ position: 'absolute', right: 0, bottom: 0, opacity: strength, transform: [{ scaleX: -1 }] }}><Weed w={70} h={120} fill={ink} /></View>
    </View>
  );
}
