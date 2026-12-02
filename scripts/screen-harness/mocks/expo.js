import React from 'react';
import { View, Text } from 'react-native';
const P = () => (globalThis.__phone || {});
// expo-router
export const router = { push: (p) => (P().calls || []).push(['push', p]), back: () => (P().calls || []).push(['back']), replace: (p) => (P().calls || []).push(['replace', p]) };
const PARAMS = {};
export const useLocalSearchParams = () => P().params || PARAMS;
export const useIsFocused = () => !P().unfocused;
// expo-camera
export const CameraView = ({ style, facing }) => <View style={[style, { backgroundColor: '#55606b', alignItems: 'center', justifyContent: 'center' }]}><Text style={{ color: '#fff' }}>FALLBACK VIEWFINDER ({facing})</Text></View>;
const PERM_OK = { granted: true, canAskAgain: false }; const PERM_NO = { granted: false, canAskAgain: false }; const ask = async () => {};
export const useCameraPermissions = () => [P().noCamera ? PERM_NO : PERM_OK, ask];
// expo-blur / gradient
export const BlurView = ({ style, children, ...rest }) => <View style={[style, { backdropFilter: 'blur(6px)' }]} pointerEvents={rest.pointerEvents}>{children}</View>;
export const LinearGradient = ({ style, children, colors }) => <View style={[style, { backgroundImage: `linear-gradient(135deg, ${(colors || []).join(',')})` }]} pointerEvents="none">{children}</View>;
// expo-battery
export const BatteryState = { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3 };
export const getBatteryStateAsync = async () => (P().charging ? 2 : 1);
export const getBatteryLevelAsync = async () => 0.64;
export const addBatteryStateListener = () => ({ remove() {} });
// expo-device
export const isDevice = true;
export const DeviceType = { PHONE: 1, TABLET: 2 };
export const deviceType = 1;
// expo-crypto
export const randomUUID = () => `id-${Math.random().toString(36).slice(2)}`;
// safe area
export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
// livekit
export const VideoTrack = ({ style, trackRef, mirror, zOrder }) => (
  <View style={[style, { backgroundColor: zOrder ? '#7a5c2e' : '#2a4258', alignItems: 'center', justifyContent: 'center', backgroundImage: zOrder ? undefined : 'repeating-linear-gradient(45deg, #2a4258 0 40px, #35536e 40px 80px)' }]}>
    <Text style={{ color: '#fff', fontSize: zOrder ? 10 : 16, textAlign: 'center' }}>{`VIDEO ${trackRef?.participant?.identity}${mirror ? ' (mirrored)' : ''}`}</Text>
  </View>
);
export default { getItem: async (k) => globalThis.localStorage.getItem(k), setItem: async (k, v) => { if (P().storageFails) throw new Error('full'); globalThis.localStorage.setItem(k, v); }, removeItem: async (k) => globalThis.localStorage.removeItem(k) };
// expo-keep-awake
export const useKeepAwake = () => {};
// @livekit/react-native-webrtc
export const RTCView = ({ style, streamURL, mirror, zOrder }) => (
  <View style={[style, { backgroundColor: zOrder ? '#7a5c2e' : '#2a4258', alignItems: 'center', justifyContent: 'center', backgroundImage: zOrder ? undefined : 'repeating-linear-gradient(45deg, #2a4258 0 40px, #35536e 40px 80px)' }]}>
    <Text style={{ color: '#fff', fontSize: zOrder ? 10 : 16, textAlign: 'center' }}>{`VIDEO ${streamURL}${mirror ? ' (mirrored)' : ''}`}</Text>
  </View>
);
// expo-haptics
export const ImpactFeedbackStyle = { Light: 'light', Medium: 'medium', Heavy: 'heavy' };
export const NotificationFeedbackType = { Success: 'success', Warning: 'warning', Error: 'error' };
export const impactAsync = async () => {};
export const selectionAsync = async () => {};
export const notificationAsync = async () => {};

// expo-modules-core: the app's own video view (native/src/player/CameraView.js).
// __phone.ownVideoView === false is an app without it (an older build).
// __phone.neverDraws lists cameras whose view never shows a frame, and
// __phone.firstFrameMs is how long the others take.
export const requireOptionalNativeModule = (name) => (name === 'LoudVideoView' && P().ownVideoView === false ? null : {});
export const requireNativeModule = () => ({});
export const requireNativeViewManager = () => function OwnVideoView({ style, track, look, fit, mirror, testID, onFirstFrame }) {
  const id = String(testID || '').replace(/^camera-/, '');
  React.useEffect(() => {
    if ((P().neverDraws || []).includes(id)) return undefined;
    const late = (P().lateCameras || {})[id];
    const t = setTimeout(() => onFirstFrame?.({ nativeEvent: {} }), late ?? P().firstFrameMs ?? 40);
    return () => clearTimeout(t);
  }, [id, track?.id]);
  return (
    <View style={[style, { backgroundColor: '#3d5a6c', alignItems: 'center', justifyContent: 'center' }]} testID={testID}>
      <Text style={{ color: '#fff' }}>{`OWN ${id}${look ? ` look@${look.strength}` : ''}${fit === 'contain' ? ' contain' : ''}${mirror ? ' mirrored' : ''}`}</Text>
    </View>
  );
};
