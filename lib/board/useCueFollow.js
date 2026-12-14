'use client';
// lib/board/useCueFollow.js — the website following a backing track's
// cue sheet during a show.
//
// Until 14 December 2026 nothing on the website did. The phone has
// followed its track's cues since 1 December (native/src/cueFollow.js),
// but a show performed from a computer, with the track playing from
// the sound desk on the board, never cut on a cue: the board did not
// ask the sound desk which sheet was loaded or where the track was.
// Found while answering Korey's "is the techniques included in the cue
// sheet too?", because a technique on a cue is no use on a device that
// does not follow cues.
//
// The rule about WHO follows: the device that plays the track. Only it
// knows where the music is. So this runs only where this computer is
// performing the show, and a phone performing follows its own.
//
// What following a cue does (lib/cueTake.js): the cut, and the cue's
// look on that camera, in one request to the programme, marked as made
// by a cue so the show stays on Auto; and the cue's technique, asked of
// the paired phone that the cue cut to (the computer's own camera has
// no lens to move).
import { useEffect, useRef } from 'react';
import { cueToTake, musicMs } from '../cueTake.js';

export const CUE_POLL_MS = 200;

/**
 * @param cues       the sheet's cues, from showCues()
 * @param active     this computer is performing a show that is live
 * @param getPlayer  () => the sound desk's track player, or null
 * @param getDelayMs () => the earphone delay the sound desk measured
 * @param getMode    () => 'auto' | 'manual', read at the moment of the cue
 * @param onCue      (cue) => void
 */
export function useCueFollow({ cues, active, getPlayer, getDelayMs, getMode, onCue }) {
  const fire = useRef(onCue); fire.current = onCue;
  useEffect(() => {
    if (!active || !Array.isArray(cues) || !cues.length) return undefined;
    let last = -1;
    const t = setInterval(() => {
      const p = getPlayer();
      if (!p || typeof p.getElapsed !== 'function') return;
      let at = 0; let playing = false;
      try { at = p.getElapsed() * 1000; playing = Boolean(p.isPlaying()); } catch { return; }
      // Where the music is for viewers, which through Bluetooth earphones
      // is a little behind the playhead (lib/cueTake.js musicMs).
      const r = cueToTake({ cues, positionMs: musicMs(at, getDelayMs()), playing, mode: getMode(), last });
      last = r.index;
      if (r.cue) fire.current?.(r.cue);
    }, CUE_POLL_MS);
    return () => clearInterval(t);
  }, [cues, active, getPlayer, getDelayMs, getMode]);
}
