'use client';
// lib/board/useSoundFacts.js — the website measuring the sound of a
// show it is performing (lib/audio/soundFacts.js has what and why).
//
// The level is read from the analyser that already sits on the
// microphone's input for the meters (lib/audioProcessing.js
// `inputAnalyser`: after the input gain, before the vocal chain and
// before the backing track joins, so it is the voice and not the mix).
// Nothing is added to the sound path and no audio is copied anywhere.
import { useEffect, useMemo, useRef } from 'react';
import { createSoundFacts, rmsOf } from '../audio/soundFacts.js';

export const SOUND_POLL_MS = 50;

/**
 * @param analyser  the AnalyserNode on the microphone input, or null
 * @param active    this computer is performing a show that is live
 * @returns { report(track), kept(n), now(track) }
 *   report  what a heartbeat carries: the facts now, the track, and a chunk of bins when twenty seconds are waiting
 *   kept    the server has that many bins: forget them
 *   now     what a cut carries: the facts now and the track, no bins
 */
export function useSoundFacts({ analyser, active }) {
  const facts = useRef(null);
  if (!facts.current) facts.current = createSoundFacts();
  useEffect(() => {
    if (!active || !analyser) { facts.current.reset(); return undefined; }
    const buffer = new Float32Array(analyser.fftSize || 512);
    const t = setInterval(() => {
      try { analyser.getFloatTimeDomainData(buffer); } catch { return; }
      facts.current.push({ t: Date.now(), rms: rmsOf(buffer) });
    }, SOUND_POLL_MS);
    return () => clearInterval(t);
  }, [analyser, active]);
  return useMemo(() => ({
    report: (track = null) => { const now = facts.current.now(Date.now()); return now ? { now, track, bins: facts.current.peek(Date.now()) } : null; },
    now: (track = null) => { const now = facts.current.now(Date.now()); return now ? { now, track } : null; },
    kept: (n) => facts.current.commit(n),
  }), []);
}
