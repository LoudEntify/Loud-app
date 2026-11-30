// Hearing yourself: the switch's state, from the phone.
//
// lib/audio/monitor.js has the words and LoudMonitor.kt makes the sound.
// This is the piece between: it asks the phone to turn the monitor on
// or off and reports what the phone said.
//
// Whether it is ON is read from the phone, never remembered here. The
// phone turns it off by itself (earphones pulled out, the screen left,
// a show taking the microphone), and a switch that still said "on"
// afterwards would be a switch that lies. The state rides along on the
// meter's own read (src/audioMeter.js), so there is no second timer.
import { useCallback, useEffect, useState } from 'react';
import { describeMonitor, monitorAvailable } from '@loud/lib/audio/monitor.js';
import { setVoiceMonitor } from '../modules/loud-camera';

/**
 * @param meter       what useAudioMeter() returned for this screen
 * @param ensureChain optional async function run before turning on, for
 *                    a screen that has not loaded the artist's settings
 *                    itself (Kit Check). Settings → Audio needs none: it
 *                    sends the chain on every change already.
 */
export function useVoiceMonitor(meter, { ensureChain = null } = {}) {
  const [refused, setRefused] = useState(null);
  const [route, setRoute] = useState(null);
  // What was just asked for, shown until the next meter read confirms
  // it, so the switch moves under the thumb rather than a beat later.
  const [pending, setPending] = useState(null);

  const polled = Boolean(meter?.monitor?.on);
  const available = monitorAvailable(meter);

  useEffect(() => { if (pending !== null && pending === polled) setPending(null); }, [pending, polled]);
  // A request the phone never confirms does not get to hold the switch.
  useEffect(() => {
    if (pending === null) return undefined;
    const timer = setTimeout(() => setPending(null), 1200);
    return () => clearTimeout(timer);
  }, [pending]);

  const set = useCallback(async (want, earphonesConfirmed = false) => {
    setRefused(null);
    if (want && ensureChain) {
      // Never a reason not to hear yourself: without settings the
      // monitor plays the voice as the microphone hears it.
      try { await ensureChain(); } catch { /* dry is still useful */ }
    }
    let r;
    try { r = await setVoiceMonitor(Boolean(want), Boolean(earphonesConfirmed)); } catch (e) { r = { ok: false, reason: 'output', error: String(e?.message || e) }; }
    if (r?.ok) {
      setPending(Boolean(r.on));
      setRoute(r.route || null);
    } else {
      setPending(null);
      setRefused(r || { reason: 'output' });
    }
    return r;
  }, [ensureChain]);

  const on = (pending ?? polled) && available;
  const described = describeMonitor({
    on,
    route,
    refused,
    stoppedBecause: meter?.monitor?.stoppedBecause || null,
    available,
  });

  return {
    on,
    available,
    line: described.line,
    confirmLabel: described.confirm,
    toggle: useCallback((want) => set(want, false), [set]),
    confirm: useCallback(() => set(true, true), [set]),
  };
}
