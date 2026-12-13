// Front or back, Flip, Rotate and zoom: the camera's own controls.
//
// One component, drawn in two places: kit check step 1 on the main
// device, and the camera-only screen on an added device (app/camera.js).
// Korey asked that an added device show "the camera view, and any other
// related setting for the camera on that view e.g flip, rotate, zoom",
// so they are the same four controls and behave the same way.
//
// `full` is false when the picture on screen is not the capturer's own
// (a fallback viewfinder): the lens can still be chosen, the rest waits.
import { View, Text, Pressable } from 'react-native';
import { color, face, size } from '../ui';
import { zoomLabel } from '@loud/lib/kitSteps.js';
import { SMOOTH_OFFER } from '@loud/lib/camera/frameRate.js';
import { Pill, kitText, INK_CONTROL } from './KitChrome';

/** Can this camera zoom at all, right now? */
export const cameraCanZoom = (full, limits) => Boolean(full && limits && limits.max > limits.min + 0.001);

/** Does this camera offer the artist a choice of frame rate? Only when it can hold 60. */
export const cameraHasRates = (full, rates) => Boolean(full && rates && Array.isArray(rates.choices));

export function CameraControls({ prefs, zoom, limits, full, onFacing, onFlip, onTurn, onZoom, rates = null, onFps = null }) {
  const canZoom = cameraCanZoom(full, limits);
  const showRates = Boolean(onFps) && cameraHasRates(full, rates);
  return (
    <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Which camera on this device">
          {['back', 'front'].map((f) => (
            <Pill
              key={f}
              kind={prefs.facing === f ? 'solid' : 'outline'}
              selected={prefs.facing === f}
              onPress={() => onFacing(f)}
              style={{ flex: 1 }}
              testID={`kit-facing-${f}`}
            >
              {f === 'back' ? 'Back camera' : 'Front camera'}
            </Pill>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Pill kind={prefs.flip ? 'solid' : 'outline'} selected={prefs.flip} disabled={!full} onPress={onFlip} accessibilityLabel="Flip the picture left to right" testID="kit-flip">Flip</Pill>
          <Pill kind={prefs.turned ? 'solid' : 'outline'} selected={prefs.turned} disabled={!full} onPress={onTurn} accessibilityLabel="Rotate the picture half a turn" testID="kit-rotate">Rotate</Pill>
          <View style={{ flex: 1 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 48, paddingHorizontal: 4, borderRadius: 24, backgroundColor: INK_CONTROL, borderWidth: 1, borderColor: 'rgba(253,255,252,0.6)' }}>
            <ZoomButton label="Zoom out" disabled={!canZoom || zoom <= limits.min + 0.001} onPress={() => onZoom(-1)} testID="kit-zoom-out">−</ZoomButton>
            <Text style={[kitText.body, { fontFamily: face.bold, fontWeight: '700', minWidth: 44, textAlign: 'center' }]} accessibilityLabel={`Zoom ${zoomLabel(zoom)}`} testID="kit-zoom-value">{zoomLabel(zoom)}</Text>
            <ZoomButton label="Zoom in" disabled={!canZoom || zoom >= limits.max - 0.001} onPress={() => onZoom(1)} testID="kit-zoom-in">+</ZoomButton>
          </View>
        </View>

        {/* 30 or 60 frames a second. Korey, 13 Dec: "bring back the choice
            of 30 or 60 FPS on the devices." From 1 Dec it was drawn only
            on a camera that holds 60 steadily, so on many phones it was
            never seen. Now it is drawn on every camera that is running;
            where the lens has no 60 to give, 60 is faint and the line
            under it says why. */}
        {showRates ? (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }} accessibilityRole="radiogroup" accessibilityLabel="How smooth the picture is">
            {SMOOTH_OFFER.map((f) => (
              <Pill
                key={f}
                kind={rates.now === f ? 'solid' : 'outline'}
                selected={rates.now === f}
                onPress={() => onFps(f)}
                disabled={!rates.choices.includes(f)}
                style={{ flex: 1 }}
                accessibilityLabel={f === 60 ? '60 frames a second, smoother' : '30 frames a second, standard'}
                testID={`kit-fps-${f}`}
              >
                {f === 60 ? '60 fps · smoother' : '30 fps'}
              </Pill>
            ))}
          </View>
        ) : null}
        {showRates && !rates.choices.includes(60) ? <Text style={kitText.small} testID="kit-fps-none">This lens does not offer 60 frames a second.</Text> : null}
    </View>
  );
}

function ZoomButton({ children, label, disabled, onPress, testID }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      hitSlop={{ top: 2, bottom: 2 }}
      style={({ pressed }) => ({ width: size.touch, height: size.touch, borderRadius: size.touch / 2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}
    >
      <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 24, color: color.porcelain, lineHeight: 28 }}>{children}</Text>
    </Pressable>
  );
}
