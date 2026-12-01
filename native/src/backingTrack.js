// The backing track, from the shared transport to the phone.
//
// lib/audio/tracks.js holds the transport, the identity rule, the
// balance and the resample ratio, and the web's panel reads the same
// module. This is the delivery: it decides nothing.
//
// Why the phone decodes the file rather than playing it: the track has
// to reach the BROADCAST. A media player would reach the artist's ears
// and leave the stream with nothing but whatever the microphone picked
// up of it — which is also why headphones are required before a track
// may be cued at all (trackPlaybackAllowed).
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  newTransport, loadTrack, unloadTrack, togglePlay as toggleTransport, seekTo,
  reportPosition, setVolume as setTransportVolume, nativeTrackConfig,
  trackIdentityOk, describeIdentity, trackPlaybackAllowed, MAX_TRACK_SECONDS,
} from '@loud/lib/audio/tracks.js';
import { usableDelayMs } from '@loud/lib/audio/sync.js';
import { useHeadphoneDelay, headphoneDelayMs } from './headphoneDelay';
import * as LoudCamera from '../modules/loud-camera';
import { DEFAULT_RATE } from './vocalChain';
import {
  subscribeBackingTrack, getBackingTrackHost, getBackingTrackVersion,
  setTransport, setLoadedTrack,
} from './backingTrackHost';

/** How often to read the playhead back. A transport readout, not a meter. */
export const POLL_MS = 250;

/** Nobody can hear it: the answer before a track has played. */
const NO_REACH = Object.freeze({ heard: false, onAir: false });

/** One empty transport, shared by every view of an unloaded host. */
const EMPTY = newTransport();

/**
 * One backing track, driven by the shared transport.
 *
 * A VIEW of ./backingTrackHost.js, not an owner of it. The samples live
 * in the native module and survive any unmount, so a transport held in
 * component state would leave a track playing into the broadcast while
 * the screen that showed it had forgotten about it — the bug #58 and
 * #62 shipped, which components/BackingTrackPanel.jsx had already fixed
 * on the web and documented in its own header.
 *
 * Every state change goes to the transport first and the native mixer
 * second, so what the screen shows and what the phone plays come from
 * the same object.
 */
export function useBackingTrack({ captureRate = DEFAULT_RATE } = {}) {
  // Subscribed rather than copied: two screens open on the same track
  // see one playhead, and a remount shows what is actually playing.
  useSyncExternalStore(subscribeBackingTrack, getBackingTrackVersion, getBackingTrackVersion);
  const host = getBackingTrackHost();
  // The host holds no definition of "no track": it starts null and the
  // empty transport comes from the shared module, so there is one of it.
  const transport = host.transport || EMPTY;
  const fileRate = host.fileRate ?? captureRate;
  const [error, setError] = useState(null);
  const [identity, setIdentity] = useState(null);
  // Whether the artist can hear it and whether viewers can, which are
  // different facts: a track auditioned before a show is the first and
  // not the second. Read back from the phone rather than assumed.
  const [reach, setReach] = useState(NO_REACH);
  // The measured headphone delay. It goes in every message to the mixer,
  // so the track goes out that far behind what the artist hears and
  // their voice lands on it for viewers (src/headphoneDelay.js).
  const delayMs = usableDelayMs(useHeadphoneDelay());

  // Push the transport at the mixer whenever either changes. The ratio
  // travels with it, because a file loaded at a different rate changes
  // it and the native side must never work it out for itself.
  useEffect(() => {
    if (transport.state === 'empty') return;
    LoudCamera.setBackingTrack(
      nativeTrackConfig({ transport, fileRate, captureRate, delayMs }),
    ).catch(() => { /* reported through state; never interrupts a show */ });
  }, [transport, fileRate, captureRate, delayMs]);

  // Read the playhead back while playing. The native mixer owns the
  // position — it is the thing consuming samples — so the transport
  // follows it rather than counting time itself, which would drift
  // against the audio exactly as a wrong resample ratio would.
  useEffect(() => {
    if (transport.state !== 'playing') return undefined;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const s = await LoudCamera.backingTrackState();
        if (!alive || !s?.loaded) return;
        setReach((x) => {
          const next = { heard: Boolean(s.playing), onAir: Boolean(s.reachingBroadcast) };
          return next.heard === x.heard && next.onAir === x.onAir ? x : next;
        });
        // The phone's sound output failed under the track. The transport
        // must not go on saying "Playing" over silence: pause it where
        // it had got to, and say why. Pressing play tries again.
        if (!s.playing && !s.ended && s.monitorError) {
          setError(`The track stopped: ${s.monitorError}.`);
          setTransport((t) => (t.state === 'playing' ? toggleTransport(reportPosition(t, s.positionSeconds)) : t));
          return;
        }
        setTransport((t) => (t.state === 'playing' ? reportPosition(t, s.positionSeconds) : t));
      } catch { /* a readout that cannot be read shows the last one */ }
    }, POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [transport.state]);

  /**
   * Load a file. `rowHash` and `fileHash` are checked first: a cue sheet
   * is a list of times and times only mean anything against one
   * recording, so a file that is not the one the sheet was written
   * against is refused rather than played (lib/audio/tracks.js).
   */
  const load = useCallback(async ({ path, trackId, rowHash, fileHash, headphones }) => {
    setError(null);

    // Every refusal goes back to the caller as well as into state. The
    // caller used to read `error` from the hook straight after awaiting
    // this, which is the value from the render before: it showed the
    // previous failure, or nothing.
    const refuse = (why) => { setError(why); return { ok: false, error: why }; };

    const allowed = trackPlaybackAllowed({ headphones });
    if (!allowed.ok) return refuse(allowed.reason);

    const ident = trackIdentityOk({ rowHash, fileHash });
    setIdentity(ident);
    if (!ident.ok) return refuse(describeIdentity(ident));

    const r = await LoudCamera.loadBackingTrack(path, MAX_TRACK_SECONDS);
    if (r?.outdated) return refuse(r.error);
    if (!r?.ok) {
      const said = typeof r?.error === 'string' && r.error.trim() ? r.error.trim() : null;
      return refuse(said ? `We could not read that track: ${said}.` : 'We could not read that track.');
    }

    setLoadedTrack({ trackId, fileRate: r.sampleRate || captureRate });
    // Paused at the start, which is the shared rule: on a phone the
    // track is mixed into the published audio, so one that began on load
    // would go out.
    setTransport(loadTrack(newTransport(), { trackId, durationS: r.durationSeconds || 0 }));
    return { ok: true, warn: allowed.warn };
  }, [captureRate]);

  const unload = useCallback(async () => {
    await LoudCamera.unloadBackingTrack();
    setTransport(unloadTrack);
    setLoadedTrack({});
    setIdentity(null);
    setError(null);
    setReach(NO_REACH);
  }, []);

  const togglePlay = useCallback(async () => {
    const now = getBackingTrackHost().transport;
    // Play on a track that has finished means "from the top". The
    // transport says so (togglePlay in lib/audio/tracks.js puts the
    // position at zero) and the phone has to be told as well: its own
    // playhead is parked at the end, and "play" from the end is nothing.
    // Sent before the transport changes, so the play that follows finds
    // the playhead already at the top.
    if (now?.state === 'ended') {
      await LoudCamera.setBackingTrack({
        ...nativeTrackConfig({ transport: now, fileRate: getBackingTrackHost().fileRate ?? captureRate, captureRate, delayMs: headphoneDelayMs() }),
        playing: false,
        seekSeconds: 0,
      }).catch(() => {});
    }
    if (now?.state !== 'playing') setError(null);
    setTransport(toggleTransport);
  }, [captureRate]);
  const setVolume = useCallback((v) => setTransport((t) => setTransportVolume(t, v)), []);

  // A seek has to reach the mixer as a seek rather than as a new
  // position: the native side holds the playhead, so telling it the
  // transport's new position is the only way it moves.
  const seek = useCallback(async (positionS) => {
    const next = setTransport((t) => seekTo(t, positionS));
    await LoudCamera.setBackingTrack({
      ...nativeTrackConfig({ transport: next, fileRate: getBackingTrackHost().fileRate ?? captureRate, captureRate, delayMs: headphoneDelayMs() }),
      seekSeconds: positionS,
    }).catch(() => {});
  }, [captureRate]);

  return { transport, fileRate, error, identity, reach, delayMs, load, unload, togglePlay, setVolume, seek };
}
