// Kit Check's room: every camera in the rig, side by side, before
// anyone is watching.
//
// ── WHY THIS EXISTS ───────────────────────────────────────────
// Kit Check said "Nothing streams" and showed one local viewfinder.
// That was honest about the broadcast and useless for the job: in the
// pilot an artist ran Kit Check to SEE the cameras they had added and
// to set which one the show opens on. The rebuilt screen showed a list
// of checks and a preview of the handset, so a second phone that had
// paired successfully looked exactly like one that had not.
//
// So Kit Check joins the artist's own rehearsal room — the one
// /api/camfeed/pair has minted since the pairing rewrite, with a
// twenty-minute token and canSubscribe — publishes this phone, and
// subscribes to the rest. The pairing route already points a paired
// phone at that room and moves it to the show room at countdown
// (its `migrate` action), so nothing new is invented here: this is the
// room the rig is already in.
//
// ── IT COSTS MONEY, AND THAT IS THE POINT ─────────────────────
// A LiveKit room bills while it is open, so rehearsal is no longer
// free. That is the trade the pilot already made and Korey confirmed
// on 2 Nov: an artist who cannot see their cameras before a show finds
// out during one. The room closes when the screen does.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { CameraSession } from './cameraSession';
import { api } from './api';
import { flipOverrideFor } from '@loud/lib/camera/facing.js';

export const REHEARSAL_IDLE = 'idle';
export const REHEARSAL_JOINING = 'joining';
export const REHEARSAL_READY = 'ready';
export const REHEARSAL_FAILED = 'failed';

/**
 * @param facing   'back' | 'front'. Changing it restarts the camera.
 * @param flip     the artist's Flip button (src/cameraPrefs.js). Also a restart:
 *                 the capturer is told which way round to send when it starts.
 * @param zoom     the zoom wanted. Applied live, and again after a restart.
 * @param turned   the picture turned over. Applied live.
 *
 * Returns, beside the room: `zoomNow` (where the lens actually is, which
 * can be short of what was asked when the camera holds it back) and
 * `limits` ({ min, max, digital }, null until the camera is running).
 */
export function useRehearsalRoom({ accessToken, enabled = true, facing = 'back', orientation = 'portrait', flip = false, zoom = 1, turned = false, fps = 30 } = {}) {
  const [phase, setPhase] = useState(REHEARSAL_IDLE);
  const [error, setError] = useState(null);
  const [degraded, setDegraded] = useState(false);
  const session = useRef(null);
  const starting = useRef(false);
  // Counts stops. A start that was still joining when a stop arrived
  // (the artist changed lens twice quickly) sees the count has moved
  // and gives up, rather than leaving a second camera open.
  const run = useRef(0);
  const [, setTick] = useState(0);
  // The latest zoom and turn, for a camera that restarts (a new lens, a
  // flip, coming back from the background) to come up as it was left.
  const wanted = useRef({ zoom, turned });
  wanted.current.zoom = zoom;
  wanted.current.turned = turned;
  const [zoomNow, setZoomNow] = useState(null);
  const [limits, setLimits] = useState(null);
  // The frame rates this lens offers and the one it is running at.
  const [rates, setRates] = useState(null);
  // This device's own picture, from the moment the camera has one. That
  // is a second or so before it is in the room, and the screen does not
  // wait for the room to show it.
  const [preview, setPreview] = useState(null);

  // One thing at a time. Opening and closing a camera are both slow, and
  // changing lens is a close followed by an open. Run side by side, a
  // close that finished late would shut the camera the next open had
  // just started, and the artist would be looking at a black screen with
  // no error. So every open and every close waits its turn here.
  const queue = useRef(Promise.resolve());
  const inTurn = useCallback((task) => {
    const next = queue.current.then(task, task);
    queue.current = next.catch(() => {});
    return next;
  }, []);

  const stop = useCallback(() => {
    run.current += 1;
    starting.current = false;
    const s = session.current;
    session.current = null;
    setPhase(REHEARSAL_IDLE);
    setZoomNow(null); setLimits(null); setRates(null); setPreview(null);
    return inTurn(async () => { if (s) await s.stop().catch(() => {}); });
  }, [inTurn]);

  const start = useCallback(() => {
    if (!accessToken || !enabled) return Promise.resolve();
    if (starting.current || session.current) return Promise.resolve();
    starting.current = true;
    const mine = run.current;
    setPhase(REHEARSAL_JOINING); setError(null);

    return inTurn(async () => {
      try {
        // A stop arrived while this was waiting its turn.
        if (mine !== run.current) return;

        const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'start' } });
        if (mine !== run.current) return;
        if (!r.ok || !r.data?.token) {
          setPhase(REHEARSAL_FAILED);
          setError(r.data?.error || 'We could not open your rehearsal room.');
          return;
        }
        setDegraded(Boolean(r.data?.degraded));

        const cam = new CameraSession({
          token: r.data.token,
          url: r.data.url,
          room: r.data.room,
          facing,
          frameRate: fps,
          steadyRate: true,
          flip: flipOverrideFor(facing, flip),
          zoom: wanted.current.zoom,
          turned: wanted.current.turned,
          orientation,
          // Rehearsal is for looking at the shot. A microphone open in a
          // room with the artist's own speakers is a feedback loop, and
          // nothing here is being recorded.
          withAudio: false,
          // The main device draws the other cameras, so it takes their
          // pictures. It takes no sound from anyone.
          see: true,
          onEvent: (kind, payload) => {
            if (kind === 'preview' && mine === run.current) setPreview(payload?.track || null);
            if (kind === 'published' || kind === 'state') setTick((n) => n + 1);
          },
        });

        try {
          await cam.start();
        } catch (e) {
          await cam.stop().catch(() => {});
          if (mine === run.current) { setPreview(null); setPhase(REHEARSAL_FAILED); setError(String(e?.message || e)); }
          return;
        }
        // Stopped while it was opening: close what was just opened,
        // before anything queued behind this gets the camera.
        if (mine !== run.current) { await cam.stop().catch(() => {}); return; }

        session.current = cam;
        // What this lens can do, and where it came up. Read once it is
        // running: the range is the running camera's own.
        try { setLimits(cam.zoomLimits()); } catch { setLimits(null); }
        try { setRates(cam.frameRates()); } catch { setRates(null); }
        setZoomNow(cam.shot?.zoom ?? 1);
        setPhase(REHEARSAL_READY);
      } finally {
        if (mine === run.current) starting.current = false;
      }
    });
  }, [accessToken, enabled, facing, orientation, flip, fps, inTurn]);

  useEffect(() => {
    if (enabled) start();
    return () => { stop(); };
    // A new frame rate is a new camera session, like a new lens.
  }, [enabled, accessToken, facing, orientation, flip, fps]); // eslint-disable-line react-hooks/exhaustive-deps

  // Turning the picture over needs no restart.
  useEffect(() => {
    const s = session.current;
    if (s && phase === REHEARSAL_READY && s.turned !== Boolean(turned)) s.setTurned(turned).catch(() => {});
  }, [turned, phase]);

  // The zoom follows what is asked for. One request at a time is the
  // session's own rule (src/cameraSession.js setZoom), so presses in
  // quick succession queue rather than fight.
  useEffect(() => {
    const s = session.current;
    if (!s || phase !== REHEARSAL_READY) return;
    const want = Number(zoom);
    if (!Number.isFinite(want) || Math.abs((s.shot?.zoom ?? 1) - want) < 0.01) return;
    let alive = true;
    s.setZoom(want).then(
      (r) => { if (alive && session.current === s) setZoomNow(r?.zoom ?? s.shot?.zoom ?? 1); },
      () => { if (alive && session.current === s) setZoomNow(s.shot?.zoom ?? 1); },
    );
    return () => { alive = false; };
  }, [zoom, phase]);

  // Leaving the screen closes the room; coming back opens it again.
  // A rehearsal room left running in the background is a bill with
  // nobody looking at it.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && enabled && !session.current && !starting.current) start();
      if (s !== 'active' && session.current) stop();
    });
    return () => sub.remove();
  }, [enabled, start, stop]);

  return { phase, error, degraded, room: session.current?.room || null, session: session.current, start, stop, zoomNow, limits, rates, preview };
}
