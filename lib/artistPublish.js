// The web artist's own camera and microphone, in the show.
//
// ── WHAT THIS FIXES ───────────────────────────────────────────
// components/artist/ConsoleScreen.jsx took the local camera with
// getUserMedia, composed a preview frame and drew it to a canvas. It
// never joined a room. Nothing in components/artist/ imported
// livekit-client at all, so an artist on the new web console was
// watching themselves locally while nothing reached a broadcast — found
// on 7 November and recorded in docs/ONE_JOURNEY.md.
//
// This is the web half of what native/src/ownCamera.js does for the
// phone (PR #40), and it deliberately mirrors it: the same route, the
// same phases, the same wording for a refusal — all from
// lib/publishing.js, so the two positions cannot describe one situation
// differently.
//
// ── THE MICROPHONE IS THE PROCESSED ONE ───────────────────────
// Not the raw stream. createPilotAudioTrack builds the artist's vocal
// chain and returns the track that comes out of it, and that is what is
// published, so what viewers hear is what the artist tuned. The graph is
// handed to lib/audioHost.js rather than held here, because the panels
// (the audio deck, the backing track, the cue editor) are views of that
// host and a graph owned by a component dies with it — the lesson that
// file's own header records, and that I had to learn again on the phone
// this morning.
//
// ── THE TOKEN ─────────────────────────────────────────────────
// /api/performer/join-show, which enforces the show window server-side
// and grants canPublish for that show's room. Nothing here mints or
// widens a grant.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Room, Track } from 'livekit-client';
import { createPilotAudioTrack, tuneMonitorEnabled, applyChainSettings } from './audioProcessing';
import { releaseAudioHost, ensureAudioGraph, getAudioHost, audioHostActive, setHostChain } from './audioHost';
import { tuneNewChain } from './audio/savedChain.js';
import { readChoice } from './deviceChoice.js';
import {
  IDLE, STARTING, LIVE, FAILED, nextPhase, joinFailureMessage,
} from './publishing';

/**
 * Join the show's room and publish this artist's camera and processed
 * microphone.
 *
 * Returns { phase, error, room, nodes, audioContext, start, stop, retry }.
 * `nodes` and `audioContext` are what the capability panels need; the
 * rest is the screen's status line.
 */
/** A name for this browser, the same every time, so the server can tell it from the artist's other devices (lib/performerSeat.js). */
export function browserDevice() {
  const KEY = 'loud.device.v1';
  try {
    let d = window.localStorage.getItem(KEY);
    if (!d) { d = `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; window.localStorage.setItem(KEY, d); }
    return d;
  } catch { return null; }
}

export function useArtistPublish({ showId, accessToken, enabled = true } = {}) {
  const [elsewhere, setElsewhere] = useState(false);
  const [phase, setPhase] = useState(IDLE);
  const [error, setError] = useState(null);
  const [graph, setGraph] = useState(null);
  const roomRef = useRef(null);
  const startingRef = useRef(false);

  const stop = useCallback(async () => {
    startingRef.current = false;
    const room = roomRef.current;
    roomRef.current = null;
    setGraph(null);
    setPhase((p) => nextPhase(p, 'stopped'));
    // The host is released rather than left holding a dead graph: a
    // panel reading a closed AudioContext would throw on a knob turn.
    releaseAudioHost('artist stopped publishing');
    if (room) await room.disconnect().catch(() => {});
  }, []);

  const start = useCallback(async ({ takeover = false } = {}) => {
    if (!showId || !accessToken || !enabled) return;
    if (startingRef.current || roomRef.current) return;
    startingRef.current = true;
    setPhase((p) => nextPhase(p, 'starting'));
    setError(null);
    setElsewhere(false);

    let joined;
    try {
      const res = await fetch('/api/performer/join-show', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ show_id: showId, device: browserDevice(), takeover }),
      });
      joined = await res.json().catch(() => null);
      if (!res.ok || !joined?.livekitToken) {
        // The show is being performed from another device (a phone,
        // usually). That is not a failure of this screen: it stays out,
        // says so, and can take the show over if asked to.
        if (res.status === 409 && joined?.occupied) setElsewhere(true);
        startingRef.current = false;
        setPhase((p) => nextPhase(p, 'failed'));
        setError(joinFailureMessage(joined?.error));
        return;
      }
    } catch {
      startingRef.current = false;
      setPhase((p) => nextPhase(p, 'failed'));
      setError(joinFailureMessage(null));
      return;
    }

    let handle = null;
    // The camera and microphone chosen in Kit Check or Settings on this
    // browser (lib/deviceChoice.js). With no choice made, both are the
    // browser's first, exactly as before 7 Dec.
    const choice = typeof window === 'undefined' ? {} : readChoice(window.localStorage);
    const room = new Room({ adaptiveStream: true, dynacast: true, ...(choice.cameraId ? { videoCaptureDefaults: { deviceId: choice.cameraId } } : {}) });
    try {
      await room.connect(joined.url, joined.livekitToken);
      roomRef.current = room;

      // The camera first: a performer with sound and no picture is a
      // worse failure than one with a picture and no sound, and if the
      // chain cannot be built the camera is already out there.
      await room.localParticipant.setCameraEnabled(true);

      // Then the vocal chain, and the track that comes out of it.
      //
      // If Kit Check has just built the chain (the artist tuned their
      // sound, cued a track, measured their earphones) it is still live
      // in lib/audioHost.js, and THAT chain goes into the show. Building
      // a second one here replaced it: the cued track stopped and the
      // sound the artist had just checked was thrown away at the moment
      // they went live. ensureAudioGraph() exists for this; it makes a
      // chain only when none is live.
      if (audioHostActive() && getAudioHost().processedTrack?.readyState !== 'live') releaseAudioHost('a finished chain was still held');
      let made = false;
      const host = await ensureAudioGraph(async () => { made = true; return createPilotAudioTrack({ deviceId: choice.micId || null }); });
      handle = { processedTrack: host.processedTrack, nodes: host.nodes, audioContext: host.audioContext, rawStream: host.rawStream, made };
      // A chain built in Kit Check may have been put to sleep by the
      // browser while the tab waited for the slot.
      if (handle.audioContext?.state === 'suspended') await handle.audioContext.resume().catch(() => {});
      // "Hear yourself" is a rehearsal aid. Left on from Kit Check it
      // would put the artist's voice in their ears, late, through the
      // show (the deck's own guard only fires if it was the deck that
      // turned it on).
      if (!made) { try { tuneMonitorEnabled(handle.nodes, false); } catch { /* the chain has no monitor */ } }
      // A chain built here, with no Kit Check before it, takes the vocal
      // settings the artist saved (on the phone or the website). Not
      // waited for: the show goes out at the preset until they arrive,
      // and a failed read changes nothing.
      if (made) tuneNewChain({ accessToken, getHost: getAudioHost, setHostChain, apply: applyChainSettings });
      await room.localParticipant.publishTrack(handle.processedTrack, {
        source: Track.Source.Microphone,
      });

      // Held outside this hook (ensureAudioGraph adopted it) so the
      // panels outlive any remount.
      setGraph({ nodes: handle.nodes, audioContext: handle.audioContext });
      startingRef.current = false;
      setPhase((p) => nextPhase(p, 'published'));
    } catch (e) {
      startingRef.current = false;
      roomRef.current = null;
      setPhase((p) => nextPhase(p, 'failed'));
      setError(e?.message || 'We could not put your camera in the show.');
      // Everything opened is closed again, in reverse: a half-joined
      // room keeps a participant in the show with nothing to publish,
      // and the egress would compose a slot for it.
      // Only a chain THIS attempt made is closed. One carried in from
      // Kit Check is the artist's checked sound, and Try again needs it.
      if (handle?.made) releaseAudioHost('publishing failed');
      await room.disconnect().catch(() => {});
    }
  }, [showId, accessToken, enabled]);

  const retry = useCallback(async () => { await stop(); await start(); }, [stop, start]);

  // Leaving the console stops publishing. Unlike the backing track —
  // whose samples live outside every component on purpose — a camera
  // that outlived its screen would be a performer in a show with no way
  // to see or stop themselves.
  useEffect(() => () => { stop(); }, [stop]);

  return {
    phase,
    error,
    // True when the show is being performed from another device and
    // this one has stayed out. takeOver() moves the show here.
    elsewhere,
    takeOver: () => start({ takeover: true }),
    room: roomRef.current,
    nodes: graph?.nodes || null,
    audioContext: graph?.audioContext || null,
    start,
    stop,
    retry,
  };
}

export { IDLE, STARTING, LIVE, FAILED };
