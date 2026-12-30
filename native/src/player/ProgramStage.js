// The programme, drawn on a phone.
//
// Korey, 2 Dec: "cuts between camera feeds should be seamless. No black
// spots, no overlaps, just quick and immediate cuts", and looks and
// transitions that work.
//
// Every camera in the show has its own view (./CameraView.js), kept for
// as long as the camera is there and all of them drawing all the time,
// one on top of the other. A cut changes which is on top. A camera with
// no picture yet is not put on top until it has one
// (lib/player/stageRules.js). A transition is the incoming camera's
// view fading or sliding in over the outgoing one. A look is drawn by
// each camera's own view.
//
// This is the same idea as the website's stage (lib/player/
// programStage.js), built from views instead of <video> elements.
//
// With LiveKit's view (see CameraView for when) none of that is
// possible: only the cameras on air are drawn, a cut is a change of
// camera in the one view, and there are no looks or transitions. That
// is how every phone behaved before 2 December.
import { GROUP_ROLES, GROUP_BAR_COLOUR, GROUP_TILE_COLOUR } from '@loud/lib/pipeline/groupShow.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Animated, Easing } from 'react-native';
import { settleStage, phoneTransition } from '@loud/lib/player/stageRules.js';
import { CameraView, ownViewWorks } from './CameraView';
import { report } from '../report';

// A group show (lib/pipeline/groupShow.js): every picture is fitted whole into its box, never cut to it.
const wholeRole = (role) => GROUP_ROLES.includes(role);

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 };

/**
 * @param cameras     every camera that is sending: [{ identity, participant, publication }]
 * @param layers      what should be on screen: [{ identity, role: 'full' | 'half' | 'corner' | 'stage' | 'cell' | 'thumb', rect: { x, y, w, h } as shares, look }]
 * @param transition  { type, durationMs }
 * @param width, height  the space, in points
 * @param fit         'cover' | 'contain' for a full or half picture
 * @param mirrorOf    identity of a camera to mirror (the artist's own front camera), or null
 * @param lookOf      (identity) => { lut, strength }: the look a camera has whether or not it is on air, so it is already graded when it is cut to
 * @param onShown     (identities) => void: whose pictures are on screen now, told whenever that changes. A viewer's player keeps those arriving and lets the rest go (lib/player/feedSession.js)
 * @param showId      for reports
 */
export function ProgramStage({ cameras = [], layers = [], transition = null, width, height, fit = 'cover', mirrorOf = null, lookOf = null, onShown = null, showId = null }) {
  const groupShow = layers.some((L) => wholeRole(L.role));
  const own = ownViewWorks();
  const ready = useRef(new Set());
  const [shown, setShown] = useState([]);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const [, bump] = useState(0);
  const fx = useRef(null);                       // { place, from, to, type, progress: Animated.Value }
  const timer = useRef(null);
  const here = useRef(new Set());
  here.current = new Set(cameras.map((c) => c.identity));
  const askedRef = useRef(layers);
  askedRef.current = layers;
  const transitionRef = useRef(transition);
  transitionRef.current = transition;

  // A camera that has gone is no longer ready, should it come back.
  for (const id of [...ready.current]) if (!here.current.has(id)) ready.current.delete(id);

  const settle = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const r = settleStage({
      shown: shownRef.current,
      asked: askedRef.current,
      // LiveKit's view draws only what is on air, so nothing can be
      // ready in advance: a cut goes at once, as it always did.
      ready: (id) => !own || ready.current.has(id),
      present: (id) => here.current.has(id),
      now: Date.now(),
    });
    if (r.changed) {
      // One full picture giving way to another, with a transition asked for.
      const t = transitionRef.current;
      const cut = r.cuts.length === 1 && askedRef.current.length === 1 && askedRef.current[0].role === 'full' ? r.cuts[0] : null;
      if (own && cut && cut.from && t && t.type !== 'cut' && t.durationMs > 0 && ready.current.has(cut.to)) {
        const progress = new Animated.Value(0);
        const mine = { ...cut, type: t.type, progress };
        fx.current = mine;
        Animated.timing(progress, { toValue: 1, duration: t.durationMs, easing: Easing.linear, useNativeDriver: true }).start(() => {
          if (fx.current === mine) { fx.current = null; bump((n) => n + 1); }
        });
      } else if (r.cuts.length) fx.current = null;
      shownRef.current = r.shown;
      setShown(r.shown);
      for (const c of r.cuts) if (c.from) report('cut_shown', { from: c.from.slice(0, 40), to: c.to.slice(0, 40), own, fx: fx.current?.type || 'cut' }, showId);
    }
    // Holding for a first frame: look again shortly, in case the frame
    // never comes and the wait has to run out.
    if (r.waiting) timer.current = setTimeout(settle, 120);
  }, [own, showId]);

  const askedKey = layers.map((L) => `${L.identity}:${L.role}`).join('|');
  const hereKey = cameras.map((c) => c.identity).join('|');
  useEffect(() => { settle(); }, [askedKey, hereKey, settle]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Whose pictures are on screen: each place's, and the one a
  // transition is still leaving.
  const leavingNow = fx.current?.from || null;
  const onAirKey = [...new Set([...shown.map((x, i) => (x?.identity && layers[i] ? x.identity : null)), leavingNow].filter(Boolean))].join('|');
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;
  useEffect(() => { onShownRef.current?.(onAirKey ? onAirKey.split('|') : []); }, [onAirKey]);

  const byId = new Map(cameras.map((c) => [c.identity, c]));
  const placeOf = new Map();
  shown.forEach((s, i) => { if (s?.identity && layers[i]) placeOf.set(s.identity, i); });

  // ── LiveKit's view: only what is on air, one view per place ──
  if (!own) {
    return (
      <View style={{ width, height, overflow: 'hidden', backgroundColor: groupShow ? GROUP_BAR_COLOUR : undefined }} testID="program-stage">
        {layers.map((L, i) => {
          const cam = byId.get(shown[i]?.identity || L.identity);
          if (!cam) return null;
          const corner = L.role === 'corner';
          return (
            <CameraView
              key={`place-${i}`}
              camera={cam}
              fit={corner ? 'cover' : wholeRole(L.role) ? 'contain' : fit}
              mirror={cam.identity === mirrorOf}
              stockZ={corner ? 1 : 0}
              style={{ position: 'absolute', left: L.rect.x * width, top: L.rect.y * height, width: L.rect.w * width, height: L.rect.h * height, borderRadius: corner ? 10 : L.role === 'thumb' ? 8 : 0, overflow: 'hidden', backgroundColor: L.role === 'thumb' ? GROUP_TILE_COLOUR : undefined }}
            />
          );
        })}
      </View>
    );
  }

  // ── the app's view: every camera, all drawing, on air on top ──
  const run = fx.current;
  const veil = run ? { opacity: run.progress.interpolate(curve(run.type, 'veil')), backgroundColor: phoneTransition(run.type, 0.5).veilColour } : null;
  return (
    <View style={{ width, height, overflow: 'hidden' }} testID="program-stage">
      {/* A group show's pictures do not cover the frame: a navy sheet keeps cameras that are off air from showing through. */}
      {groupShow ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height, zIndex: 1, backgroundColor: GROUP_BAR_COLOUR }} /> : null}
      {cameras.map((cam) => {
        const i = placeOf.get(cam.identity);
        const L = i === undefined ? null : layers[i];
        const corner = L?.role === 'corner';
        const rect = L ? L.rect : { x: 0, y: 0, w: 1, h: 1 };
        // The camera a transition is leaving stays where it was, under
        // the one arriving, until the transition is over.
        const leaving = run && run.from === cam.identity;
        const arriving = run && run.to === cam.identity;
        const z = L ? (corner ? 4 : arriving ? 3 : 2) : leaving ? 1 : 0;
        const box = { position: 'absolute', left: rect.x * width, top: rect.y * height, width: rect.w * width, height: rect.h * height, zIndex: z, elevation: 0, borderRadius: corner ? 10 : L?.role === 'thumb' ? 8 : 0, overflow: 'hidden', ...(L?.role === 'thumb' ? { backgroundColor: GROUP_TILE_COLOUR } : null) };
        const moving = arriving ? {
          opacity: run.progress.interpolate(curve(run.type, 'opacity')),
          transform: [
            { translateX: run.progress.interpolate(curve(run.type, 'dx', width)) },
            { translateY: run.progress.interpolate(curve(run.type, 'dy', height)) },
            { scale: run.progress.interpolate(curve(run.type, 'scale')) },
          ],
        } : null;
        return (
          <Animated.View key={cam.identity} style={[box, moving]} testID={L ? `on-air-${i}` : undefined}>
            <CameraView
              camera={cam}
              fit={L && wholeRole(L.role) ? 'contain' : L && !corner ? fit : 'cover'}
              look={L ? L.look : lookOf ? lookOf(cam.identity) : null}
              mirror={cam.identity === mirrorOf}
              onReady={() => { if (!ready.current.has(cam.identity)) { ready.current.add(cam.identity); settle(); } }}
              style={FILL}
            />
          </Animated.View>
        );
      })}
      {veil ? <Animated.View pointerEvents="none" style={[FILL, { zIndex: 6 }, veil]} /> : null}
    </View>
  );
}

/** One number of a phone transition, as the steps an animated value is read through. */
function curve(type, what, size = 1) {
  const STEPS = 20;
  const inputRange = []; const outputRange = [];
  for (let k = 0; k <= STEPS; k += 1) {
    const u = k / STEPS;
    inputRange.push(u);
    outputRange.push(phoneTransition(type, u)[what] * size);
  }
  return { inputRange, outputRange, extrapolate: 'clamp' };
}
