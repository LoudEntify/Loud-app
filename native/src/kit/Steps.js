// The six kit check steps, one screen each.
//
// lib/kitSteps.js decides what each step has earned. These draw it and
// pass presses up; none of them holds a camera, a microphone or a
// measurement of its own. The route (app/artist/kit-check.js) owns
// those once, so walking back and forth between steps restarts nothing.
import { useEffect } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { color, face, size, Icon, LevelMeter } from '../ui';
import { micWatchStep } from '@loud/lib/audio/meter.js';
import { zoomLabel } from '@loud/lib/kitSteps.js';
import { useMeter, IS_EMULATOR, EMULATOR_MIC_HINT, meterIsDigitallySilent } from '../audioMeter';
import { HearYourself } from '../HearYourself';
import { OldAppNotice } from '../OldAppNotice';
import { TrackReadout } from '../TrackReadout';
import { useBackingTrack } from '../backingTrack';
import { RoomFeed } from './KitCanvas';
import { Panel, Pill, Mark, MarkLine, kitText, INK_CONTROL, INK_PANEL, LINE } from './KitChrome';

const Spacer = () => <View style={{ flex: 1 }} />;

/** A line of words over the sharp picture, on its own patch of ink so it reads over anything. */
function OverPicture({ children, style }) {
  return (
    <View style={[{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: INK_PANEL }, style]}>
      {children}
    </View>
  );
}

// ── 1. Camera ──────────────────────────────────────────────────
//
// The picture is sharp and the controls sit at the bottom, out of the
// frame's middle, because this is the step where the artist is looking
// at the shot.
export function StepCamera({ state, prefs, zoom, limits, controls, viewersSee, problem, onFacing, onFlip, onTurn, onZoom, onRetry, onAllow }) {
  const full = controls === 'full';
  const canZoom = full && limits && limits.max > limits.min + 0.001;
  return (
    <>
      <Spacer />
      <View style={{ paddingHorizontal: 12, gap: 12 }}>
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

        <OverPicture style={{ alignSelf: 'stretch', gap: 6 }}>
          <MarkLine mark={state.mark} line={state.line} testID="kit-camera-state" />
          {full ? <Text style={kitText.small}>{viewersSee}</Text> : null}
          {full && limits && !canZoom ? <Text style={kitText.small}>This camera has no zoom of its own.</Text> : null}
          {problem ? <Text style={[kitText.small, { color: color.orange }]} accessibilityRole="alert" testID="kit-camera-problem">{problem}</Text> : null}
          {!full && state.mark !== 'stop' ? (
            <Text style={kitText.small}>Flip, rotate and zoom work once your camera is connected.</Text>
          ) : null}
          {onRetry ? <Pill onPress={onRetry} height={44} testID="kit-camera-retry">Try again</Pill> : null}
          {onAllow ? <Pill kind="go" onPress={onAllow} height={48} testID="kit-camera-allow">Allow the camera</Pill> : null}
        </OverPicture>
      </View>
    </>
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

// ── 2. More cameras ────────────────────────────────────────────
//
// Korey, 1 Dec: "at the camera set up stage we do not need to be
// seeing a list of unadded cameras. We just need to see the active
// camera and an add camera button, and the views of the added cameras."
//
// So a tile here is a camera that is SENDING, and nothing else. A code
// nobody scanned and a phone that went to sleep last week are not
// cameras, and listing them is how this screen came to show six "Main
// camera" chips.
export function StepCameras({ state, tiles, showingKey, onShow, onAdd, opening }) {
  return (
    <>
      <Spacer />
      <View style={{ gap: 12 }}>
        <OverPicture style={{ marginHorizontal: 12 }}>
          <Text style={kitText.small}>Tap a camera to see it full screen.</Text>
        </OverPicture>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 10 }}>
          {tiles.map((t) => {
            const on = t.key === showingKey;
            return (
              <Pressable
                key={t.key}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${t.title}, ${t.sub}. Show it full screen.`}
                onPress={() => onShow(t.key)}
                testID={`kit-camera-tile-${t.key}`}
                style={({ pressed }) => ({ width: 108, height: 148, borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: on ? color.teal : 'rgba(253,255,252,0.5)', backgroundColor: color.ink, opacity: pressed ? 0.85 : 1 })}
              >
                {on || !t.camera ? (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 }}>
                    <Text style={[kitText.small, { textAlign: 'center' }]}>{on ? 'On screen' : 'This device'}</Text>
                  </View>
                ) : (
                  <RoomFeed camera={t.camera} overlay mirror={Boolean(t.mirror)} />
                )}
                <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: 'rgba(1,22,39,0.82)' }}>
                  <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 15, color: color.porcelain }} numberOfLines={1}>{t.title}</Text>
                  <Text style={{ fontFamily: face.regular, fontSize: 13, color: '#dbe5ec' }} numberOfLines={1}>{t.sub}</Text>
                </View>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add camera"
            onPress={onAdd}
            testID="kit-add-camera"
            style={({ pressed }) => ({ width: 108, height: 148, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(253,255,252,0.7)', backgroundColor: INK_CONTROL, alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.85 : 1 })}
          >
            <Icon.Plus size={26} color={color.porcelain} />
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 16, color: color.porcelain }}>Add camera</Text>
          </Pressable>
        </ScrollView>

        <OverPicture style={{ alignSelf: 'stretch', marginHorizontal: 12, gap: 8 }}>
          <MarkLine mark={state.mark} line={state.line} testID="kit-cameras-state" />
          {opening ? (
            opening.isOpening
              ? <Text style={kitText.small} testID="kit-opening-on">The show opens on this camera.</Text>
              : <Pill onPress={opening.choose} disabled={opening.saving} height={44} testID="kit-open-on-this">Open the show on this camera</Pill>
          ) : null}
        </OverPicture>
      </View>
    </>
  );
}

// ── 3. Microphone ──────────────────────────────────────────────

/**
 * The bar and the verdict. A small component because it is the one
 * thing on this step that redraws ten times a second (src/audioMeter.js).
 *
 * `watch` is a ref the route owns, so the verdict the artist earned is
 * still there when they step away and come back.
 */
function MicLevel({ watch, onVerdict }) {
  const meter = useMeter();

  useEffect(() => {
    if (meter.source === 'none') return;
    const before = watch.current;
    const next = micWatchStep(before, {
      level: meter.blocked ? null : meter.level,
      blocked: meter.blocked,
      nowMs: Date.now(),
    });
    watch.current = next;
    if (next.status !== before.status || next.detail !== before.detail) {
      onVerdict({ status: next.status, detail: next.detail });
    }
  }, [meter, onVerdict, watch]);

  const needsPermission = meter.blocked?.kind === 'permission';
  return (
    <View style={{ gap: 10 }}>
      {!meter.blocked && meter.source !== 'none' ? <LevelMeter dark height={14} level={meter.level} testID="kit-mic-meter" /> : null}
      {needsPermission ? (
        <Pill onPress={meter.askForMicrophone} height={48} testID="kit-mic-allow">{meter.blocked?.button || 'Allow the microphone'}</Pill>
      ) : null}
      {/* On an emulator, total silence has one usual cause and it is
          not the artist. Said here so nobody has to be asked. */}
      {IS_EMULATOR && meterIsDigitallySilent(meter) ? (
        <Text style={kitText.small} testID="kit-mic-emulator">{EMULATOR_MIC_HINT}</Text>
      ) : null}
    </View>
  );
}

/** The same switch as Settings, Audio, so the sound checked here is the sound tuned there. */
function HearYourselfHere({ ensureChain }) {
  const meter = useMeter();
  return <HearYourself dark meter={meter} ensureChain={ensureChain} />;
}

export function StepMic({ state, watch, onVerdict, ensureChain, onSoundSettings }) {
  return (
    <>
      <Spacer />
      <Panel testID="kit-step-mic">
        <Text style={kitText.heading}>Say a few words</Text>
        <MicLevel watch={watch} onVerdict={onVerdict} />
        <MarkLine mark={state.mark} line={state.line} testID="kit-mic-state" />
        <OldAppNotice dark />
        <View style={{ height: 1, backgroundColor: LINE }} />
        <HearYourselfHere ensureChain={ensureChain} />
        <Pill onPress={onSoundSettings} testID="kit-sound-settings">Change my sound settings</Pill>
      </Panel>
    </>
  );
}

// ── 4. Track and headphones ────────────────────────────────────
export function StepTrack({ state, earphones, onEarphones, onSync, onChooseTrack }) {
  const backing = useBackingTrack();
  const t = backing.transport;
  const has = t.state !== 'empty';
  return (
    <>
      <Spacer />
      <Panel testID="kit-step-track">
        {has ? (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={kitText.small}>Backing track for this show</Text>
              <Text style={[kitText.heading, { fontSize: 20 }]} numberOfLines={2} testID="kit-track-title">{backing.title || 'Your cued track'}</Text>
            </View>
            <TrackReadout dark testID="kit-track-readout" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pill kind="solid" onPress={backing.togglePlay} style={{ flex: 1 }} testID="kit-track-play">
                {t.state === 'playing' ? 'Pause' : t.state === 'ended' ? 'Play again' : 'Play'}
              </Pill>
              <Pill onPress={onChooseTrack} style={{ flex: 1 }} testID="kit-track-change">Change track</Pill>
            </View>
            {backing.error ? <Text style={kitText.small}>{backing.error}</Text> : null}
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={kitText.heading}>No backing track</Text>
            <Text style={kitText.small}>That is fine. If you sing to a track, choose it from your studio library and it plays in your earphones and to your viewers.</Text>
            <Pill onPress={onChooseTrack} testID="kit-track-choose">Choose a track</Pill>
          </View>
        )}

        <View style={{ height: 1, backgroundColor: LINE }} />

        <Text style={kitText.heading}>Your earphones</Text>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Your earphones">
          {[['wired', 'Wired'], ['bluetooth', 'Bluetooth']].map(([key, label]) => (
            <Pill key={key} kind={earphones === key ? 'solid' : 'outline'} selected={earphones === key} onPress={() => onEarphones(key)} style={{ flex: 1 }} testID={`kit-earphones-${key}`}>
              {label}
            </Pill>
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Mark mark={state.mark} />
          <Text style={[kitText.body, { flex: 1 }]} accessibilityLiveRegion="polite" testID="kit-track-state">{state.line}</Text>
          <Pill kind={state.needsSync ? 'go' : 'outline'} onPress={onSync} height={44} testID="kit-sync-open">Sync headphones</Pill>
        </View>
        {has ? (
          <Pressable accessibilityRole="button" onPress={backing.unload} testID="kit-track-none" style={{ minHeight: size.touch, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[kitText.small, { color: color.porcelain, textDecorationLine: 'underline', fontSize: 16 }]}>No track for this show</Text>
          </Pressable>
        ) : null}
      </Panel>
    </>
  );
}

// ── 5. Phone ready ─────────────────────────────────────────────
const PHONE_ROWS = [
  { key: 'connection', title: 'Connection' },
  { key: 'charging', title: 'Power' },
  { key: 'dnd', title: 'Do Not Disturb' },
];

export function StepPhone({ state, onMeasureAgain, dnd }) {
  const rows = Object.fromEntries(state.rows.map((r) => [r.key, r]));
  return (
    <>
      <Spacer />
      <Panel testID="kit-step-phone" style={{ gap: 0, paddingVertical: 6 }}>
        {PHONE_ROWS.map((row, i) => {
          const r = rows[row.key] || { mark: 'checking', line: '' };
          return (
            <View key={row.key} testID={`check-${row.key}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 10, borderBottomWidth: i === PHONE_ROWS.length - 1 ? 0 : 1, borderBottomColor: LINE }}>
              <Mark mark={r.mark} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[kitText.body, { fontFamily: face.bold, fontWeight: '700' }]}>{row.title}</Text>
                <Text style={kitText.small}>{r.line}</Text>
              </View>
              {row.key === 'connection' && r.mark === 'warn' ? <Pill onPress={onMeasureAgain} height={44} testID="kit-connection-again">Check again</Pill> : null}
              {row.key === 'dnd' && r.mark !== 'ok' ? (
                dnd.opened
                  ? <Pill kind="go" onPress={dnd.confirm} height={44} testID="kit-dnd-confirm">It is on</Pill>
                  : <Pill onPress={dnd.open} height={44} testID="kit-dnd-open">Turn on</Pill>
              ) : null}
            </View>
          );
        })}
      </Panel>
      <Text style={[kitText.small, { marginHorizontal: 28, marginTop: 10 }]}>Orange is a warning, not a stop. You can still go on.</Text>
    </>
  );
}

// ── 6. Ready ───────────────────────────────────────────────────
export function StepReady({ rows, verdict, line, goLabel, onGo, onJump, busy, note }) {
  return (
    <>
      <Spacer />
      <Panel testID="kit-step-ready" style={{ gap: 0, paddingVertical: 4 }}>
        {rows.map((r, i) => (
          <Pressable
            key={r.step}
            accessibilityRole="button"
            accessibilityLabel={`${r.label}. Change.`}
            onPress={() => onJump(r.step)}
            testID={`kit-summary-${r.step}`}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: i === rows.length - 1 ? 0 : 1, borderBottomColor: LINE, opacity: pressed ? 0.8 : 1 })}
          >
            <Mark mark={r.mark} size={24} />
            <Text style={[kitText.body, { flex: 1, fontSize: 18 }]} numberOfLines={2}>{r.label}</Text>
            <Text style={[kitText.small, { color: color.porcelain, textDecorationLine: 'underline' }]}>Change</Text>
          </Pressable>
        ))}
      </Panel>

      <View style={{ paddingHorizontal: 12, paddingTop: 16, gap: 6 }}>
        <Pill kind="go" onPress={onGo} disabled={!verdict.canGo || busy} height={60} testID="kit-finish">
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 22, color: color.ink }}>{busy ? 'Saving' : goLabel}</Text>
        </Pill>
        <Text style={[kitText.small, { textAlign: 'center' }]} accessibilityLiveRegion="polite">{verdict.canGo ? line : verdict.line}</Text>
        {note ? <Text style={[kitText.small, { textAlign: 'center', color: color.porcelain }]} testID="kit-ready-note">{note}</Text> : null}
      </View>
    </>
  );
}
