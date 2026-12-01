// The backing track, from the shared transport to the phone: the wiring.
//
// lib/audio/tracks.js holds the rules (the transport, the identity
// check, the balance, the resample ratio), and the web's panel reads the
// same module. src/backingTrackHost.js holds the state, outside every
// screen. src/trackController.js does the work, once, for all screens.
// This file hands the controller the phone's real parts and gives
// screens two hooks to watch with. It decides nothing.
//
// Why the phone decodes the file rather than playing it: the track has
// to reach the BROADCAST. A media player would reach the artist's ears
// and leave the stream with nothing but whatever the microphone picked
// up of it — which is also why headphones are required before a track
// may be cued at all (trackPlaybackAllowed).
import { useEffect, useSyncExternalStore } from 'react';
import {
  newTransport, loadTrack, unloadTrack, togglePlay, seekTo, reportPosition,
  setVolume, nativeTrackConfig, trackIdentityOk, describeIdentity,
  trackPlaybackAllowed, MAX_TRACK_SECONDS, playheadMs,
} from '@loud/lib/audio/tracks.js';
import { usableDelayMs } from '@loud/lib/audio/sync.js';
import * as LoudCamera from '../modules/loud-camera';
import { DEFAULT_RATE } from './vocalChain';
import {
  subscribeBackingTrack, subscribeBackingTrackShape, getBackingTrackHost,
  getBackingTrackVersion, getBackingTrackShapeVersion,
  setTransport, setLoadedTrack, setTrackFacts, setTrackHeadphones,
} from './backingTrackHost';
import {
  useHeadphoneDelay, headphoneDelayMs, subscribeHeadphoneDelay, loadHeadphoneDelay,
} from './headphoneDelay';
import { createTrackController } from './trackController';

/** How often the playhead is read back while a track plays. A transport readout, not a meter. */
export const POLL_MS = 250;

/** One empty transport, shared by every view of an unloaded host. */
const EMPTY = newTransport();

// One controller for the whole app. Screens do not get their own.
const controller = createTrackController({
  host: {
    get: getBackingTrackHost,
    setTransport,
    setLoadedTrack,
    setFacts: setTrackFacts,
    subscribeShape: subscribeBackingTrackShape,
  },
  native: {
    loadBackingTrack: LoudCamera.loadBackingTrack,
    setBackingTrack: LoudCamera.setBackingTrack,
    backingTrackState: LoudCamera.backingTrackState,
    unloadBackingTrack: LoudCamera.unloadBackingTrack,
  },
  rules: {
    newTransport, loadTrack, unloadTrack, togglePlay, seekTo, reportPosition,
    setVolume, nativeTrackConfig, trackIdentityOk, describeIdentity, trackPlaybackAllowed,
  },
  delay: { ms: headphoneDelayMs, subscribe: subscribeHeadphoneDelay, load: loadHeadphoneDelay },
  captureRate: DEFAULT_RATE,
  maxSeconds: MAX_TRACK_SECONDS,
  pollMs: POLL_MS,
});

// The same functions for every screen and every render, so a screen can
// put them in a dependency list without re-running anything.
const ACTIONS = Object.freeze({
  load: controller.load,
  unload: controller.unload,
  togglePlay: controller.togglePlay,
  setVolume: controller.setVolume,
  seek: controller.seek,
  setHeadphones: setTrackHeadphones,
});

/**
 * Where the playhead is this instant, in milliseconds. Asked of the
 * mixer itself rather than read from the last poll, which can be a
 * quarter of a second old: a cue placed on a beat has to land on it
 * (app/artist/cues.js). Falls back to the last poll if the mixer does
 * not answer.
 */
export async function playheadNowMs() {
  try {
    const r = await LoudCamera.backingTrackState();
    if (Number.isFinite(r?.positionSeconds)) return Math.max(0, Math.round(r.positionSeconds * 1000));
  } catch { /* the last poll will do */ }
  return playheadMs(getBackingTrackHost().transport || EMPTY);
}

/**
 * The backing track, for a SCREEN.
 *
 * Re-renders when the artist does something (loads, plays, pauses, moves
 * the volume) or the phone reports something (it ended, it stopped, it
 * is reaching viewers). Does NOT re-render as the playhead moves: that
 * is four times a second for the length of a song, and a whole screen
 * redrawn that often is a screen whose buttons answer late.
 *
 * `transport.positionS` is therefore the position as of this render.
 * Anything that DRAWS the position uses useTrackPosition(), or the
 * ready-made <TrackReadout />.
 */
export function useBackingTrack() {
  useSyncExternalStore(subscribeBackingTrackShape, getBackingTrackShapeVersion, getBackingTrackShapeVersion);
  useEffect(() => { controller.start(); }, []);
  const delayMs = usableDelayMs(useHeadphoneDelay());
  const host = getBackingTrackHost();
  return {
    // The host holds no definition of "no track": it starts null and the
    // empty transport comes from the shared module, so there is one.
    transport: host.transport || EMPTY,
    fileRate: host.fileRate ?? DEFAULT_RATE,
    error: host.error,
    identity: host.identity,
    reach: host.reach,
    // The loaded track's name, its fingerprint and the artist's answer
    // about their earphones (null with no track).
    title: host.title,
    rowHash: host.rowHash,
    headphones: host.headphones,
    delayMs,
    ...ACTIONS,
  };
}

/**
 * The live transport, playhead included, for the small piece of screen
 * that draws it. Re-renders on every change. Keep what uses this small.
 */
export function useTrackPosition() {
  useSyncExternalStore(subscribeBackingTrack, getBackingTrackVersion, getBackingTrackVersion);
  useEffect(() => { controller.start(); }, []);
  return getBackingTrackHost().transport || EMPTY;
}
