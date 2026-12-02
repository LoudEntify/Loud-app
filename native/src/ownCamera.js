// The artist's own phone, as a camera in their own show.
//
// ── THE GAP THIS CLOSES ───────────────────────────────────────
// Until now the artist's phone was not a camera at all. The console
// never joined the LiveKit room; its "You" tile was a MediaTile with
// nothing behind it, and the main area said "Not live yet" in words
// because "the console cannot show the composed frame itself". The only
// code that published was native/app/camera.js, the screen a SECOND
// phone lands on after scanning a pairing code.
//
// So an artist with one phone had an empty room. Nothing to compose,
// nothing to send, and no preview anywhere in the artist app — which is
// exactly what the first device test found: no feed on the artist
// screen, and nothing reaching YouTube even with the compositor ready.
// The missing piece was never the egress switch; it was that nobody was
// in the room.
//
// ── WHY A HOOK AND NOT A SCREEN ───────────────────────────────
// Two screens need this and must not each have their own: Kit Check
// (rehearsal, where an artist checks the shot before anyone is
// watching) and the console (the show). Two implementations would be
// two sets of lifecycle bugs around one native camera, and a phone with
// two owners of its camera is how you get a black preview and no error.
//
// ── THE TOKEN ─────────────────────────────────────────────────
// /api/performer/join-show, the same route the web performer uses. It
// enforces the show window server-side and grants canPublish for the
// show's own room. Nothing here mints or widens a grant.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { CameraSession } from './cameraSession';
import { viewerDeviceId } from './viewMeter';
import { api } from './api';
import { loadCameraPrefs } from './cameraPrefs';
import { flipOverrideFor } from '@loud/lib/camera/facing.js';
import { reconnectDelayMs } from '@loud/lib/player/liveRoomRules.js';
import { rejoinVerdict } from '@loud/lib/delivery.js';

export const OWN_CAMERA_IDLE = 'idle';
export const OWN_CAMERA_STARTING = 'starting';
export const OWN_CAMERA_LIVE = 'live';
export const OWN_CAMERA_FAILED = 'failed';

/**
 * @param showId        the show whose room to join
 * @param accessToken   the artist's session
 * @param enabled       false keeps the camera off (a viewer, or a show
 *                      the artist is not performing in)
 * @param facing        'back' | 'front' to force a lens; leave it out and
 *                      the lens chosen in kit check is used
 * @param orientation   the show's orientation, for the upright plan
 *
 * Returns { phase, error, session, track, status, audio, rejoining, start, stop, retry }.
 * `rejoining` is true while a dropped connection is being put back.
 * `session` and `track` are what a preview needs; everything else is the
 * screen's status line.
 */
export function useOwnCamera({ showId, accessToken, enabled = true, facing: facingAsked = null, orientation = 'portrait' } = {}) {
  // Whether the screen named a lens. If it did not, the one the artist
  // chose in kit check is used.
  const asked = facingAsked === 'back' || facingAsked === 'front';
  const facing = asked ? facingAsked : 'back';
  const [phase, setPhase] = useState(OWN_CAMERA_IDLE);
  const [error, setError] = useState(null);
  const [track, setTrack] = useState(null);
  const [status, setStatus] = useState(null);
  // Whether the microphone is going out. A show with a picture and no
  // sound is a bad show, and the artist should be told rather than find
  // out afterwards.
  const [audio, setAudio] = useState(false);
  const session = useRef(null);
  // Guards a second start while the first is still connecting. Two
  // CameraSessions against one native camera is the black-preview bug.
  const starting = useRef(false);

  // ── STAYING IN THE SHOW ─────────────────────────────────────
  // Korey, 1 Dec: "viewers do not lose artist audio or video at any
  // time. Except if the artist closes the show." Viewers now watch the
  // room itself, so the artist's own connection IS the show. Two things
  // used to take it away without anyone closing anything:
  //
  //   1. The sign-in renews itself about once an hour. This hook
  //      restarted on every new token, so the camera and microphone
  //      were torn down and put back once an hour, mid-show. The token
  //      is now read when it is needed and renewing it restarts nothing.
  //   2. A connection LiveKit could not mend by itself (a longer loss of
  //      signal) ended the session, and nothing put it back until the
  //      artist left the screen and returned. Now it is put back here,
  //      quickly at first and then every eight seconds, for as long as
  //      this screen is open.
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  const signedIn = Boolean(accessToken);
  const [elsewhere, setElsewhere] = useState(false);
  const takeoverRef = useRef(false);
  const again = useRef({ on: false, attempt: 0, timer: null });
  const startRef = useRef(null);
  const [rejoining, setRejoining] = useState(false);

  const rejoin = useCallback(() => {
    const a = again.current;
    if (a.timer) return;
    a.on = true;
    const wait = reconnectDelayMs(a.attempt);
    a.attempt += 1;
    setRejoining(true); setPhase(OWN_CAMERA_STARTING); setError(null);
    a.timer = setTimeout(async () => {
      a.timer = null;
      const s = session.current;
      session.current = null;
      setTrack(null); setAudio(false);
      if (s) await s.stop().catch(() => {});
      if (again.current.on) startRef.current?.();
    }, wait);
  }, []);

  const stop = useCallback(async () => {
    starting.current = false;
    const a = again.current;
    if (a.timer) clearTimeout(a.timer);
    again.current = { on: false, attempt: 0, timer: null };
    setRejoining(false);
    const s = session.current;
    session.current = null;
    setTrack(null); setStatus(null); setAudio(false); setPhase(OWN_CAMERA_IDLE);
    if (s) await s.stop().catch(() => {});
  }, []);

  const start = useCallback(async () => {
    const accessToken = tokenRef.current;
    if (!showId || !accessToken || !enabled) return;
    if (starting.current || session.current) return;
    starting.current = true;
    setPhase(OWN_CAMERA_STARTING); setError(null);

    // No signal at all makes this throw rather than answer.
    // This phone's name, the same every time it asks, so the server can
    // tell this phone coming back from a second device trying to
    // perform the same show (lib/performerSeat.js).
    const device = await viewerDeviceId().catch(() => null);
    const takeover = takeoverRef.current; takeoverRef.current = false;
    const join = await api('/api/performer/join-show', { method: 'POST', accessToken, body: { show_id: showId, device, takeover } }).catch(() => ({ ok: false, status: 0, data: null }));
    setElsewhere(Boolean(join.status === 409 && join.data?.occupied));
    if (!join.ok || !join.data?.livekitToken) {
      starting.current = false;
      // Being put back after a drop: no answer, or a server having a bad
      // moment, is a reason to try again. A plain "no" (the show is
      // over, it is not your show) is not.
      if (again.current.on && rejoinVerdict(join.status) === 'again') { rejoin(); return; }
      again.current.on = false; setRejoining(false);
      setPhase(OWN_CAMERA_FAILED);
      // join-show says why in plain words — too early, window closed,
      // not your show — and those are better than anything invented here.
      setError(join.data?.error || 'We could not put your camera in the show.');
      return;
    }

    // Bring the added cameras along. A camera paired during kit check is
    // in the rehearsal room; this points every one of the artist's
    // cameras at this show's room, and each follows within a few seconds
    // (src/pairedCameraController.js on a phone, the camera page in a
    // browser). Until 1 December only the pilot's old browser kit check
    // did this, so cameras added from the app were never in the show.
    // It changes nothing for a camera that is already there, and a
    // failure is not a reason to hold the main camera back.
    api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'migrate', show_id: showId } }).catch(() => {});

    // The artist's saved vocal chain, for the session to install before
    // the microphone opens (src/cameraSession.js says why it is there).
    // A read that fails does not hold a show up: the session keeps
    // whatever chain is already set, or the preset.
    const saved = await api('/api/artist/audio', { accessToken }).catch(() => null);

    // How the artist set this device's camera in kit check: the lens,
    // the zoom, flipped or not, turned over or not. Until 1 December the
    // show ignored all of it and opened on the back camera at 1x, so
    // the framing an artist checked was not the framing that went out.
    // A read that fails gives the plain camera, which is what there was
    // before. `facing` passed by the screen still wins when a screen
    // asks for a particular lens.
    const prefs = await loadCameraPrefs().catch(() => null);
    const lens = asked ? facing : (prefs?.facing || facing);

    const cam = new CameraSession({
      audioSettings: saved?.ok ? saved.data?.settings : null,
      token: join.data.livekitToken,
      url: join.data.url,
      room: join.data.roomName,
      facing: lens,
      // 30, or 60 where the artist chose it in kit check and this lens
      // can hold it. The session settles it against what the camera
      // offers, so a saved 60 on a lens that cannot is run at 30.
      frameRate: prefs?.fps ?? 30,
      steadyRate: true,
      flip: flipOverrideFor(lens, Boolean(prefs?.flip)),
      zoom: prefs?.zoom ?? 1,
      turned: Boolean(prefs?.turned),
      orientation,
      // The artist's own phone carries the sound. A paired camera on a
      // stand does not: its microphone would add room noise and echo to
      // a mix that already has the performer in it.
      withAudio: true,
      // The main device draws every camera in the show, and hears the
      // other artist in a Versus show. Never its own side of the stage.
      see: true,
      hear: 'others',
      onEvent: (kind, payload) => {
        if (kind === 'published') {
          setTrack(payload?.trackSid || true); setPhase(OWN_CAMERA_LIVE);
          again.current.on = false; again.current.attempt = 0; setRejoining(false);
        }
        // The connection is gone and LiveKit has stopped trying. Only
        // when it is still this session's: a stop() we asked for clears
        // `session` first, so it never lands here.
        if (kind === 'link' && payload?.state === 'disconnected' && session.current === cam) rejoin();
        if (kind === 'state') setStatus(cam.status());
        if (kind === 'audio') setAudio(Boolean(payload?.on));
        // A warning is the camera telling the artist something about the
        // shot — the phone on its side, a frame rate it could not hold —
        // and it must not read as a failure, because the camera is running.
        if (kind === 'error') { setPhase(OWN_CAMERA_FAILED); setError(String(payload?.message || payload || 'The camera stopped.')); }
      },
    });

    try {
      await cam.start();
      session.current = cam;
    } catch (e) {
      await cam.stop().catch(() => {});
      starting.current = false;
      if (again.current.on) { rejoin(); return; }
      setPhase(OWN_CAMERA_FAILED);
      setError(String(e?.message || e));
    } finally {
      starting.current = false;
    }
  }, [showId, enabled, facing, asked, orientation, rejoin]);
  startRef.current = start;

  useEffect(() => {
    if (enabled) start();
    return () => { stop(); };
    // start/stop are stable per input; re-running on every render would
    // tear the camera down mid-show.
    // `signedIn`, not the token: a renewed sign-in must not restart it.
  }, [enabled, showId, signedIn, facing, orientation]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android reclaims the camera when the app goes to the background, and
  // comes back with a dead track rather than an error. Restarting on
  // return is the difference between an artist glancing at a message and
  // an artist whose show quietly stopped sending.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !enabled) return;
      // Waiting out a timer to be put back: do it now instead.
      const a = again.current;
      if (a.on && a.timer) { clearTimeout(a.timer); a.timer = null; a.attempt = 0; rejoin(); return; }
      if (!session.current && !starting.current) start();
    });
    return () => sub.remove();
  }, [enabled, start]);

  // The show is being performed from another device of this artist.
  // `takeOver` moves it here: the other device is taken out of the room
  // and this one goes in.
  const takeOver = useCallback(() => { takeoverRef.current = true; stop().then(() => startRef.current?.()); }, [stop]);
  return { phase, error, session: session.current, track, status, audio, rejoining, elsewhere, takeOver, start, stop, retry: () => { stop().then(start); } };
}
