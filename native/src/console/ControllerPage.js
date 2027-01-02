// The controller: the show's picture desk, on a phone.
//
// Korey, 2 Dec, point 3: "Controller (whether desktop/laptop or mobile)
// should have the viewers window, then active video list of camera feeds
// and effect view window of selected camera all on the same page to
// allow controller see what look is like before they publish any time
// during their control." Point 5: "where main camera is also a
// controller, then a swipe right should introduce this controller
// screen, while a swipe left back takes artist to the performer screen."
//
// One page, top to bottom:
//
//   VIEWERS SEE   what is on air, drawn the way a viewer's screen draws it
//   PREVIEW       the camera picked below, with the look being tried on
//                 it. Nothing here is on air until Take or Use this look.
//   CAMERAS       every camera that is sending, live, with which is on
//                 air. Tap one to preview it.
//   LOOK          looks to try on the previewed camera, and how strong
//   TRANSITION    how the next cut is made
//   TAKE          put the previewed camera on air, with the look tried
//
// A look that is being tried is drawn only in the preview. It reaches
// viewers when it is published: with Take (the camera goes on air
// wearing it) or with Use this look (it is put on that camera where it
// is, on air or not).
//
// Everything goes through the programme (lib/program.js) with the same
// `change` the performer screen uses, so the two pages, a laptop and a
// second person can never disagree about what is on air.
import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { color, space, face, radius, surface, textOnDark } from '../ui';
import { ProgramStage } from '../player/ProgramStage';
import { CameraView } from '../player/CameraView';
import { camerasInRoom, cameraForCut } from '../ui/Stage';
import { LOOK_CHOICES, TRANSITION_CHOICES } from '@loud/lib/direction.js';
import { lookFor, lookIsOn } from '@loud/lib/program.js';
import { roleOfIdentity } from '@loud/lib/player/liveRoomRules.js';
import { CUTS, directorLabel } from '@loud/lib/liveCuts.js';
import { PerformBar } from './PerformBar';
import { FloatPressable, glow } from '../ui/Float';

const STRENGTHS = [0.5, 0.75, 1];
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const labelOf = (role) => (role === 'spare' ? 'Spare' : CUTS.find((c) => c.role === role)?.label || role);

function Chip({ on, label, onPress, disabled = false, testID, wide = false }) {
  return (
    <FloatPressable
      accessibilityRole="button"
      accessibilityLabel={`${label}${on ? ', chosen' : ''}${disabled ? ', not available' : ''}`}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={{ minHeight: 44, minWidth: wide ? 88 : 56, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.45 : 1, ...glow(on ? 'teal' : 'porcelain', { radius: 12, strong: on }) }}
    >
      <Text style={{ fontFamily: on ? face.bold : face.regular, fontWeight: on ? '700' : '400', fontSize: 15, color: color.porcelain }} numberOfLines={1}>{label}</Text>
    </FloatPressable>
  );
}

const Heading = ({ children }) => <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 12, letterSpacing: 1.1, color: 'rgba(253,255,252,0.75)' }}>{children}</Text>;

/**
 * @param room      the show's room, as this device is in it (or null)
 * @param slot      whose cameras these are
 * @param program   what is on air (lib/program.js)
 * @param showLook  the show's own look
 * @param change    (what, by) => Promise<{ ok, refused }>, from useProgram
 * @param rows      the cameras as the Cuts sheet sees them: [{ role, label, available, why }]
 * @param width     the page's width in points
 * @param topInset  room to leave at the top for the screen's own bar
 * @param onDone    called to go back to the performer screen (null hides the button)
 * @param by        'artist' on the artist's own device, 'controller' on a device given the desk
 * @param perform   { cameras, cueBlocked } when a performance can be started from here (a live solo show), or null
 */
export function ControllerPage({ room, slot = 'a', program, showLook = null, change, rows = [], width, topInset = 96, bottomInset = 24, onDone = null, by = 'artist', showId = null, perform = null }) {
  const cameras = camerasInRoom(room).filter((c) => !c.slot || c.slot === slot);
  const onAirCam = cameraForCut(cameras, program.cut, slot);
  const onAirRole = onAirCam ? onAirCam.role : null;

  // The camera in the preview: the one picked, or whatever is on air.
  const [picked, setPicked] = useState(null);
  const pickedCam = cameras.find((c) => c.identity === picked) || null;
  const previewCam = pickedCam || onAirCam;
  const previewRole = previewCam ? previewCam.role : null;
  useEffect(() => { if (picked && !pickedCam) setPicked(null); }, [picked, pickedCam]);

  // The look being tried on it. It starts as the look that camera has.
  const published = previewRole ? lookFor(program, previewRole, showLook) : { lut: 'none', strength: 1 };
  const [draft, setDraft] = useState(null);
  useEffect(() => { setDraft(null); }, [previewCam?.identity]);
  const trying = draft || published;
  const changedLook = Boolean(draft) && (draft.lut !== published.lut || draft.strength !== published.strength);

  const [busy, setBusy] = useState(null);
  const [said, setSaid] = useState(null);
  const say = (s) => { setSaid(s); if (s) setTimeout(() => setSaid((cur) => (cur === s ? null : cur)), 4000); };

  const roleKey = cameras.map((c) => `${c.identity}:${c.role}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lookOf = useMemo(() => (identity) => lookFor(program, cameras.find((c) => c.identity === identity)?.role || roleOfIdentity(identity), showLook), [program, showLook, roleKey]);

  async function take() {
    if (!previewRole || busy) return;
    // Paired cameras hold every cut: this device's camera is the spare.
    if (previewRole === 'spare') { say('Your other cameras hold every cut, so this one is the spare. It goes on air only if they stop.'); return; }
    setBusy('take');
    const what = { take: previewRole };
    if (changedLook) what.look = { camera: previewRole, ...trying };
    const r = await change(what, by);
    setBusy(null);
    if (!r.ok) { say(r.refused || 'That did not reach the show.'); return; }
    setDraft(null);
  }
  async function useLook() {
    if (!previewRole || busy || !changedLook) return;
    setBusy('look');
    const r = await change({ look: { camera: previewRole, ...trying } }, by);
    setBusy(null);
    if (!r.ok) { say(r.refused || 'That did not reach the show.'); return; }
    setDraft(null);
  }
  async function setTransition(type) {
    const r = await change({ transition: { type } }, by);
    if (!r.ok) say(r.refused || 'That did not reach the show.');
  }

  // Two windows side by side, each the show's own shape.
  const gap = 10;
  const winW = Math.floor((width - space.l * 2 - gap) / 2);
  const winH = Math.round(winW * (16 / 9));
  const previewIsOnAir = Boolean(previewCam && onAirCam && previewCam.identity === onAirCam.identity);

  return (
    <View style={{ width, flex: 1, backgroundColor: color.inkDeep }} testID="controller-page">
      <ScrollView contentContainerStyle={{ paddingTop: topInset, paddingBottom: bottomInset, paddingHorizontal: space.l, gap: space.m }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Text style={[textOnDark.sectionHeading, { flex: 1 }]}>Controller</Text>
          <Chip
            on={program.mode === 'manual'}
            label={directorLabel(program.mode)}
            onPress={() => change(program.mode === 'manual' ? { mode: 'auto' } : { mode: 'manual' }, by)}
            testID="control-director"
            wide
          />
          {/* "Back", not "Perform": since 20 Dec Perform starts a performance. */}
          {onDone ? <Chip label="Back" onPress={onDone} testID="control-done" wide /> : null}
        </View>
        {/* Perform, and End performance (Korey, 20 Dec): a song inside the show. */}
        {perform ? <PerformBar program={program} cameras={perform.cameras} cueBlocked={perform.cueBlocked} line
          onStart={(direction) => change({ perform: 'start', direction }, by)} onEnd={() => change({ perform: 'end' }, by)} /> : null}

        {/* The two windows. */}
        <View style={{ flexDirection: 'row', gap }}>
          <View style={{ width: winW, gap: 6 }}>
            <Heading>VIEWERS SEE</Heading>
            <View style={{ width: winW, height: winH, borderRadius: radius.field, overflow: 'hidden', backgroundColor: color.ink, borderWidth: 2, borderColor: color.red }} testID="control-program">
              {onAirCam ? (
                <ProgramStage
                  cameras={cameras}
                  layers={[{ identity: onAirCam.identity, role: 'full', rect: WHOLE, look: lookOf(onAirCam.identity) }]}
                  transition={program.transition}
                  lookOf={lookOf}
                  width={winW - 4}
                  height={winH - 4}
                  showId={showId}
                />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 }}><Text style={textOnDark.supporting}>No camera is sending yet</Text></View>
              )}
            </View>
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 13, color: color.porcelain }} testID="control-on-air">{onAirRole ? `ON AIR · ${labelOf(onAirRole).toUpperCase()}` : 'NOTHING ON AIR'}</Text>
          </View>

          <View style={{ width: winW, gap: 6 }}>
            <Heading>PREVIEW</Heading>
            <View style={{ width: winW, height: winH, borderRadius: radius.field, overflow: 'hidden', backgroundColor: color.ink, borderWidth: 2, borderColor: changedLook || !previewIsOnAir ? color.teal : 'rgba(253,255,252,0.3)' }} testID="control-preview">
              {previewCam ? (
                // Its own view of the camera, wearing the look being
                // tried. A different key per camera: a view keeps the
                // camera it was made for.
                <CameraView key={`preview-${previewCam.identity}`} camera={previewCam} look={trying} fit="cover" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 }}><Text style={textOnDark.supporting}>Pick a camera below</Text></View>
              )}
            </View>
            <Text style={{ fontFamily: face.regular, fontSize: 13, color: color.porcelain }} testID="control-preview-line" numberOfLines={1}>
              {previewRole ? `${labelOf(previewRole)}${lookIsOn(trying) ? ` · ${LOOK_CHOICES.find((l) => l.key === trying.lut)?.label || trying.lut}` : ''}${changedLook ? ' · not on air yet' : ''}` : ' '}
            </Text>
          </View>
        </View>

        {/* Take, and publish the look without cutting. */}
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <FloatPressable
            accessibilityRole="button"
            accessibilityLabel={previewRole ? `Take ${labelOf(previewRole)}` : 'Take'}
            disabled={!previewRole || Boolean(busy) || (previewIsOnAir && !changedLook)}
            onPress={take}
            testID="control-take"
            style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', ...glow('red', { radius: 14, strong: true }), opacity: !previewRole || busy || (previewIsOnAir && !changedLook) ? 0.45 : 1 }}
          >
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 18, color: color.white }}>{busy === 'take' ? 'Taking' : previewIsOnAir ? 'On air' : `Take ${previewRole ? labelOf(previewRole) : ''}`}</Text>
          </FloatPressable>
          <FloatPressable
            accessibilityRole="button"
            accessibilityLabel="Use this look on this camera"
            disabled={!changedLook || Boolean(busy)}
            onPress={useLook}
            testID="control-use-look"
            style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', ...glow('porcelain', { radius: 14 }), opacity: !changedLook || busy ? 0.45 : 1 }}
          >
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 16, color: color.porcelain }}>{busy === 'look' ? 'Sending' : 'Use this look'}</Text>
          </FloatPressable>
        </View>
        {said ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.orange }} accessibilityLiveRegion="polite" testID="control-said">{said}</Text> : null}

        {/* Every camera that is sending. */}
        <Heading>CAMERAS</Heading>
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s }}>
          {cameras.map((cam) => {
            const role = cam.role;
            const air = onAirCam?.identity === cam.identity;
            const inPreview = previewCam?.identity === cam.identity;
            return (
              <Pressable
                key={cam.identity}
                accessibilityRole="button"
                accessibilityLabel={`${labelOf(role)} camera${air ? ', on air' : ''}${inPreview ? ', in the preview' : ''}`}
                onPress={() => setPicked(cam.identity)}
                testID={`control-feed-${role}`}
                style={{ width: 96, gap: 4 }}
              >
                <View style={{ width: 96, height: 128, borderRadius: 10, overflow: 'hidden', backgroundColor: color.ink, borderWidth: 3, borderColor: air ? color.red : inPreview ? color.teal : 'rgba(253,255,252,0.25)' }}>
                  <CameraView camera={cam} look={lookOf(cam.identity)} fit="cover" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
                  {air ? <View style={{ position: 'absolute', left: 4, top: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: color.red }}><Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 10, color: color.white }}>ON AIR</Text></View> : null}
                </View>
                <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 14, color: color.porcelain, textAlign: 'center' }}>{labelOf(role)}</Text>
              </Pressable>
            );
          })}
          {!cameras.length ? <Text style={textOnDark.supporting}>No camera is sending yet.</Text> : null}
        </ScrollView>
        {rows.filter((r) => !r.available && r.role !== 'broll').map((r) => (
          <Text key={r.role} style={textOnDark.supporting}>{r.label}: {r.why}</Text>
        ))}

        {/* The look to try on the previewed camera. */}
        <Heading>LOOK{previewRole ? ` · ${labelOf(previewRole).toUpperCase()}` : ''}</Heading>
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s }}>
          {LOOK_CHOICES.map((l) => (
            <Chip key={l.key} on={trying.lut === l.key} label={l.label} disabled={!previewRole} onPress={() => setDraft({ lut: l.key, strength: l.key === 'none' ? 1 : trying.strength || 1 })} testID={`control-look-${l.key}`} wide />
          ))}
        </ScrollView>
        {lookIsOn(trying) ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Text style={[textOnDark.supporting, { width: 72 }]}>How much</Text>
            {STRENGTHS.map((s) => (
              <Chip key={s} on={Math.abs((trying.strength || 1) - s) < 0.01} label={s === 1 ? 'Full' : s === 0.75 ? 'Most' : 'Half'} onPress={() => setDraft({ lut: trying.lut, strength: s })} testID={`control-strength-${s}`} />
            ))}
          </View>
        ) : null}

        {/* How the next cut is made. */}
        <Heading>TRANSITION</Heading>
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s }}>
          {TRANSITION_CHOICES.map((t) => (
            <Chip key={t.key} on={program.transition.type === t.key} label={t.label} onPress={() => setTransition(t.key)} testID={`control-transition-${t.key}`} wide />
          ))}
        </ScrollView>
      </ScrollView>
    </View>
  );
}
