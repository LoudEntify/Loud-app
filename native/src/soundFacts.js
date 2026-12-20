// The phone measuring the sound of a show it is performing
// (lib/audio/soundFacts.js has what is measured and why).
//
// The level comes from the vocal chain's own meter, the same reading
// the Kit Check meter draws (native/src/audioMeter.js): the microphone
// as the chain hears it, ten times a second. Nothing is added to the
// sound path and no audio is copied anywhere: one number per reading
// goes into the arithmetic and a handful come out every half second.
import { useEffect, useMemo, useRef } from 'react';
import { createSoundFacts } from '@loud/lib/audio/soundFacts.js';
import { meterSource, METER_POLL_MS } from '@loud/lib/audio/meter.js';
import { vocalChainState } from './vocalChain';

/**
 * @param active  this phone is performing a show that is live
 * @returns { report(track), kept(n), now(track) } as lib/board/useSoundFacts.js
 */
export function useSoundFacts({ active }) {
  const facts = useRef(null);
  if (!facts.current) facts.current = createSoundFacts();
  useEffect(() => {
    if (!active) { facts.current.reset(); return undefined; }
    let busy = false;
    const t = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const chain = await vocalChainState();
        // Only while the chain holds the microphone: any other reading is not the show's sound.
        if (meterSource(chain) === 'broadcast' && Number.isFinite(chain.rms)) facts.current.push({ t: Date.now(), rms: chain.rms });
      } catch { /* a reading that fails is a reading skipped */ }
      busy = false;
    }, METER_POLL_MS);
    return () => clearInterval(t);
  }, [active]);
  return useMemo(() => ({
    report: (track = null) => { const now = facts.current.now(Date.now()); return now ? { now, track, bins: facts.current.peek(Date.now()) } : null; },
    now: (track = null) => { const now = facts.current.now(Date.now()); return now ? { now, track } : null; },
    kept: (n) => facts.current.commit(n),
  }), []);
}
