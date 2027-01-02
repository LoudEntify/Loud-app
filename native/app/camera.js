// This device as a camera, and nothing else.
//
// Korey, 1 Dec: "once a device pairs as a camera and it is not the main
// device, the only thing we should be able to see on the app is the
// camera view, and any other related setting for the camera on that
// view e.g flip, rotate, zoom."
//
// So this screen has two faces and no way to anything else while it is
// a camera:
//
//   not joined   point at the code on the main device, or type it
//   a camera     the picture, full screen, with its own four controls
//                and one way out: Stop being a camera
//
// The phone's back button does nothing while it is a camera, and the
// app opens here again if it is closed (app/index.js), because a camera
// on a stand that forgets what it is when the screen locks is no use in
// a show.
//
// The machine underneath is src/pairedCameraController.js: it follows
// the artist from rehearsal into the show and stops when the main
// device removes it. This file draws its state.
//
// Two cameras live here, and only one at a time: Expo's CameraView
// while scanning, then the capturer once joined. They never run
// together, because two owners of one camera is how a phone ends up
// with a black preview and no error.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, AppState, BackHandler, KeyboardAvoidingView } from 'react-native';
import { Text, TextInput } from '../src/ui/Text';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, MediaTile, Button, Badge, color, space, face, textOnDark, KEYBOARD_BEHAVIOR, KEYBOARD_OFFSET } from '../src/ui';
import { cameraTitle, cameraBadge, cleanPairCode } from '@loud/lib/cameraLink.js';
import { viewersSeeLine } from '@loud/lib/camera/facing.js';
import { nextZoom } from '@loud/lib/kitSteps.js';
import { pairedCamera, usePairedCamera } from '../src/pairedCamera';
import { RoomFeed } from '../src/kit/KitCanvas';
import { CameraControls } from '../src/kit/CameraControls';
import { Pill, kitText, INK_PANEL } from '../src/kit/KitChrome';

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };

export default function CameraOnly() {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [perm, requestPerm] = useCameraPermissions();
  const cam = usePairedCamera({ resume: Boolean(perm?.granted) });
  const [typed, setTyped] = useState('');
  const [away, setAway] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const isCamera = cam.phase !== 'idle';

  useEffect(() => { const sub = AppState.addEventListener('change', (s) => setAway(s !== 'active')); return () => sub.remove(); }, []);

  // A camera has one way out, and it is the button that says so.
  useEffect(() => {
    if (!focused || !isCamera) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [focused, isCamera]);

  // Opened by the link in a scanned code (loudentify://camera?code=…):
  // the web page a phone's own camera opens hands the code to the app,
  // and the app joins with it, once, without the person typing anything.
  const { code: linkedCode } = useLocalSearchParams();
  const usedLink = useRef(null);
  useEffect(() => {
    if (!perm?.granted || !linkedCode || usedLink.current === linkedCode) return;
    if (pairedCamera.get().phase !== 'idle') return;
    usedLink.current = linkedCode;
    pairedCamera.join(String(linkedCode));
  }, [perm?.granted, linkedCode]);

  const onScan = useCallback(({ data }) => { if (pairedCamera.get().phase === 'idle') pairedCamera.join(data); }, []);
  const joinTyped = useCallback(() => { pairedCamera.join(typed); }, [typed]);
  const stop = useCallback(async () => { setLeaving(false); await pairedCamera.stop({ forget: true }); }, []);

  if (!perm) return <Screen dark />;

  if (!perm.granted) {
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.xl, gap: space.m }}>
          <Text style={textOnDark.screenTitle}>Join as a camera</Text>
          <Text style={textOnDark.body}>Loudentify needs the camera to be a camera. Nothing is sent until this device joins an artist&apos;s show with their code.</Text>
          <Button kind="main" onPress={requestPerm} testID="allow-camera">Allow the camera</Button>
          <Button kind="quietDark" size="medium" onPress={() => router.back()}>Not now</Button>
        </View>
      </Screen>
    );
  }

  // ── Not joined: scan the code, or type it ────────────────────
  if (!isCamera) {
    const canJoin = Boolean(cleanPairCode(typed));
    return (
      <View style={{ flex: 1, backgroundColor: color.ink }} testID="camera-join">
        <CameraView style={FILL} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
        <KeyboardAvoidingView behavior={KEYBOARD_BEHAVIOR} keyboardVerticalOffset={KEYBOARD_OFFSET} style={{ flex: 1, justifyContent: 'space-between' }}>
          <View style={{ paddingTop: Math.max(insets.top, 16) + 8, paddingHorizontal: 12 }}>
            <View style={{ padding: 14, borderRadius: 16, backgroundColor: INK_PANEL, gap: 4 }}>
              <Text style={kitText.title} accessibilityRole="header">Join as a camera</Text>
              <Text style={kitText.small}>Point this device at the code on the main device. It becomes a camera only: sound, cues and the show are run from the main one.</Text>
            </View>
          </View>
          <View style={{ margin: 12, marginBottom: Math.max(insets.bottom, 8) + 12, padding: 16, borderRadius: 20, backgroundColor: INK_PANEL, gap: 12 }}>
            {cam.line ? <Text style={kitText.body} accessibilityLiveRegion="polite" testID="camera-stopped-line">{cam.line}</Text> : null}
            {cam.error ? <Text style={[kitText.body, { color: color.orange }]} accessibilityRole="alert" testID="camera-join-error">{cam.error}</Text> : null}
            <Text style={kitText.small}>Or type the code</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                returnKeyType="go"
                onSubmitEditing={() => { if (canJoin) joinTyped(); }}
                placeholder="ABC 123"
                placeholderTextColor="rgba(253,255,252,0.45)"
                accessibilityLabel="Camera code"
                testID="camera-code"
                style={{ flex: 1, height: 52, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(253,255,252,0.6)', paddingHorizontal: 14, fontFamily: face.bold, fontWeight: '700', fontSize: 22, letterSpacing: 3, color: color.porcelain, backgroundColor: 'rgba(1,22,39,0.6)' }}
              />
              <Pill kind="go" onPress={joinTyped} disabled={!canJoin} height={52} testID="camera-join-typed">Join</Pill>
            </View>
            <Pill onPress={() => router.back()} height={48} testID="camera-leave">Not now</Pill>
          </View>
        </KeyboardAvoidingView>
      </View>
    );
  }

  // ── A camera ─────────────────────────────────────────────────
  const session = pairedCamera.session();
  const pub = session?.room?.localParticipant
    ? (session.publication || session.room.localParticipant.getTrackPublication?.('camera'))
    : null;
  const live = cam.phase === 'live' && pub?.track;
  const badge = cameraBadge({ context: cam.context, sending: cam.sending });
  // Rotate reads as "on" whenever the picture is not the plain upright one.
  const prefs = { facing: cam.facing, flip: cam.flip, turned: cam.turned || cam.orientation !== 'portrait', fps: cam.fps };

  return (
    <View style={{ flex: 1, backgroundColor: color.ink }} testID="camera-only">
      <View style={FILL}>
        {live
          ? <RoomFeed camera={{ participant: session.room.localParticipant, publication: pub }} mirror={cam.facing === 'front'} />
          : <MediaTile label={cam.phase === 'failed' ? 'Not sending' : 'Starting the camera'} style={{ flex: 1 }} />}
      </View>

      <View style={{ flex: 1, justifyContent: 'space-between' }}>
        <View style={{ paddingTop: Math.max(insets.top, 16) + 8, paddingHorizontal: 12, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Badge kind={badge.kind}>{badge.text}</Badge>
            <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: INK_PANEL }}>
              <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 17, color: color.porcelain }} testID="camera-title">{cameraTitle(cam.role)}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: INK_PANEL }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cam.sending ? color.teal : color.orange }} />
              <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.porcelain }} accessibilityLiveRegion="polite" testID="camera-connection">{cam.sending ? 'Connected' : 'Not sending'}</Text>
            </View>
          </View>
          {away ? (
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: INK_PANEL }}>
              <Text style={[kitText.small, { color: color.orange }]}>Keep Loudentify in front. The camera stops in the background.</Text>
            </View>
          ) : null}
          {cam.cue ? (
            // A dolly needs the person holding this phone to walk on time:
            // the count and the instruction, large enough to read at arm's length.
            <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 14, borderRadius: 16, backgroundColor: color.teal }} testID="camera-cue">
              <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 24, lineHeight: 30, color: color.ink, textAlign: 'center' }} accessibilityLiveRegion="assertive">{cam.cue}</Text>
            </View>
          ) : null}
          {live && cam.fps === 60 ? (
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: INK_PANEL }} testID="camera-fps-note">
              <Text style={kitText.small}>{cam.rates?.floats ? '60 fps uses more battery and data, and may dip in low light.' : '60 fps uses more battery and data.'}</Text>
            </View>
          ) : null}
          {cam.note?.text ? (
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: INK_PANEL }} testID="camera-note">
              <Text style={[kitText.small, { color: color.porcelain }]} numberOfLines={3}>{cam.note.text}</Text>
            </View>
          ) : null}
          {cam.notes.length ? (
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: INK_PANEL, gap: 2 }}>
              {cam.notes.map((n, i) => <Text key={i} style={[kitText.small, { fontSize: 13 }]} numberOfLines={2}>{n}</Text>)}
            </View>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: 12, paddingBottom: Math.max(insets.bottom, 8) + 12, gap: 12 }}>
          {cam.phase === 'failed' ? (
            <View style={{ padding: 14, borderRadius: 16, backgroundColor: INK_PANEL, gap: 10 }}>
              <Text style={[kitText.body, { color: color.orange }]} accessibilityRole="alert" testID="camera-error">{cam.error || 'The camera is not sending.'}</Text>
              <Pill kind="go" onPress={pairedCamera.retry} height={48} testID="camera-retry">Try again</Pill>
            </View>
          ) : (
            <CameraControls
              prefs={prefs}
              zoom={cam.zoom}
              limits={cam.limits}
              full={Boolean(live)}
              onFacing={(facing) => pairedCamera.setLens({ facing })}
              onFlip={() => pairedCamera.setLens({ flip: !cam.flip })}
              onTurn={pairedCamera.rotate}
              onZoom={(direction) => { if (cam.limits) pairedCamera.setZoom(nextZoom(cam.zoom, direction, cam.limits)); }}
              // Korey, 13 Dec: "bring back the choice of 30 or 60 FPS on the devices."
              // Shown when this lens can hold 60, as in Kit Check on the main device.
              rates={cam.rates ? { ...cam.rates, now: cam.fps } : null}
              onFps={(fps) => pairedCamera.setFps(fps)}
            />
          )}

          <View style={{ padding: 14, borderRadius: 16, backgroundColor: INK_PANEL, gap: 10 }}>
            <Text style={kitText.small}>
              This device is a camera only. Sound, cues and the show itself are run from the main device. Keep it plugged in and on this screen. Sending {cam.orientation === 'landscape' ? 'landscape' : 'portrait'}{cam.turned ? ', turned over' : ''}. {viewersSeeLine(cam.facing, cam.flip)}
            </Text>
            {leaving ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pill onPress={() => setLeaving(false)} height={48} style={{ flex: 1 }} testID="camera-stay">Keep being a camera</Pill>
                <Pill onPress={stop} height={48} style={{ flex: 1, backgroundColor: color.red, borderColor: color.red }} testID="camera-stop-confirm">Stop</Pill>
              </View>
            ) : (
              <Pill onPress={() => setLeaving(true)} height={48} testID="camera-stop">Stop being a camera</Pill>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
