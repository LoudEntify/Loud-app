// The profile picture ring, and the LIVE banner when the artist is on.
//
// The same shape and colours as the website's components/AvatarRing.jsx:
// a 32-point ring, teal to orange to red, porcelain inside it, then the
// picture. While the person is live the ring turns red, a glow breathes
// round it and a LIVE banner sits across its foot.
import { useEffect, useId, useRef } from 'react';
import { View, Animated, Easing } from 'react-native';
import { Text } from './Text';
import Svg, { Polygon, Defs, ClipPath, LinearGradient, Stop, Image as SvgImage, Text as SvgText, G } from 'react-native-svg';
import { color, face } from './tokens';

// The web component's clip-path, as percentages of the box.
const POINTS = '50,0 59.27,3.41 69.13,3.81 76.39,10.51 85.36,14.64 89.49,23.61 96.19,30.87 96.59,40.73 100,50 96.59,59.27 96.19,69.13 89.49,76.39 85.36,85.36 76.39,89.49 69.13,96.19 59.27,96.59 50,100 40.73,96.59 30.87,96.19 23.61,89.49 14.64,85.36 10.51,76.39 3.81,69.13 3.41,59.27 0,50 3.41,40.73 3.81,30.87 10.51,23.61 14.64,14.64 23.61,10.51 30.87,3.81 40.73,3.41';

const inset = (k) => `translate(${50 - 50 * k} ${50 - 50 * k}) scale(${k})`;

export function Avatar({ src, name, size = 72, live = false, style, testID }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!live) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [live, pulse]);

  const ring = Math.max(3.5, (2.5 / size) * 100);
  const k1 = (100 - ring * 2) / 100;
  const k2 = (100 - ring * 3.6) / 100;
  const initial = String(name || '').trim().charAt(0).toUpperCase() || '?';

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name || 'Profile'} picture${live ? ', live now' : ''}`}
      style={[{ width: size, height: size }, style]}
    >
      {live ? (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 2, top: 2, right: 2, bottom: 2, borderRadius: size / 2, boxShadow: `0px 0px ${Math.round(size * 0.22)}px 2px rgba(231,29,54,0.85)`, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }} />
      ) : null}
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={live ? color.red : color.teal} />
            <Stop offset="0.5" stopColor={live ? color.red : color.orange} />
            <Stop offset="1" stopColor={color.red} />
          </LinearGradient>
          <ClipPath id={`c${id}`}>
            <Polygon points={POINTS} transform={inset(k2)} />
          </ClipPath>
        </Defs>
        <Polygon points={POINTS} fill={`url(#g${id})`} />
        <Polygon points={POINTS} transform={inset(k1)} fill={color.porcelain} />
        <Polygon points={POINTS} transform={inset(k2)} fill="#dfe5e6" />
        <SvgText x="50" y="62" textAnchor="middle" fontSize="34" fontWeight="700" fill={color.ink}>{initial}</SvgText>
        {src ? (
          <G clipPath={`url(#c${id})`}>
            <SvgImage href={{ uri: src }} x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid slice" />
          </G>
        ) : null}
      </Svg>
      {live ? (
        <View style={{ position: 'absolute', alignSelf: 'center', bottom: -6, paddingHorizontal: Math.max(5, size * 0.09), paddingVertical: 1, borderRadius: 5, backgroundColor: color.red, borderWidth: 1.5, borderColor: color.porcelain }}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: Math.max(9, Math.round(size * 0.15)), letterSpacing: 1, color: color.white }}>LIVE</Text>
        </View>
      ) : null}
    </View>
  );
}
