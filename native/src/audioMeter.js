// The input meter, read from the vocal chain.
//
// Korey, 5 Nov: "There is no audio signal indicator." This is the phone
// half of it. LoudVocalChain measures the input level on every 10ms
// frame of microphone audio — after the input trim, before the chain,
// which is "what the microphone is hearing" — and holds the peak until
// it is read. So polling ten times a second loses nothing: each read
// reports the loudest frame since the last one rather than whichever
// frame it happened to land on.
//
// What a level MEANS is not decided here. lib/audio/meter.js decides
// that, and the browser's meter reads the same module, so a voice that
// reads "good" on a laptop reads "good" on a phone.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Device from 'expo-device';
import { AppState } from 'react-native';
import {
  describeLevel, describeReduction, describeNoInput, meterSource, METER_POLL_MS,
} from '@loud/lib/audio/meter.js';
import {
  vocalChainState, startInputMeter, stopInputMeter, inputMeterState,
} from '../modules/loud-camera';
import {
  MIC_GRANTED, MIC_BLOCKED, micPermissionState, ensureMicPermission,
  describeMicPermission, openAppSettings,
} from './micPermission';

export const SILENT = Object.freeze({
  installed: false,
  source: 'none',
  level: describeLevel({ peak: 0, rms: 0 }),
  reduction: describeReduction(0),
  blocked: null,
  capture: 'none',
  frames: 0,
  // The artist's own monitor (src/voiceMonitor.js). Off whenever there
  // is no capture, because the capture is what feeds it.
  monitor: Object.freeze({ on: false, stoppedBecause: null }),
});

/** After a failure, how long before trying to open the microphone again. */
const RETRY_MS = 2000;

/**
 * Poll whichever microphone is readable, while `enabled` and the app is
 * in front.
 *
 * ── TWO PATHS, ONE MICROPHONE ─────────────────────────────────
 * This used to read the vocal chain and only the vocal chain, which made
 * it a meter that worked during a broadcast and nowhere else — and the
 * screens that show it, Settings → Audio and Kit Check, are both
 * outside a broadcast. An artist sang into a bar that never moved.
 *
 * So: the chain while it is capturing (that is the audio that actually
 * leaves), and a standalone capture otherwise, started here and stopped
 * when this screen goes away or a show takes the microphone. The choice
 * is meterSource() in lib/audio/meter.js rather than a condition here,
 * because it is a rule and it is tested.
 *
 * ── THE PERMISSION (30 Nov) ───────────────────────────────────
 * The standalone capture needs the microphone permission and nothing
 * ever asked for it (src/micPermission.js has the whole story). This
 * hook now asks, once, the first time it needs the microphone. If the
 * answer is no it does not ask again by itself — a prompt that
 * reappears every time a screen opens is how a person learns to tap
 * "don't ask again" — and hands the screen `askForMicrophone` to put
 * behind a button.
 *
 * A capture that will not open is retried every two seconds, not every
 * tick. It used to be every tick, which was ten attempts a second to
 * open a microphone that had just refused.
 *
 * Stops when the app goes to the background, because nothing is being
 * captured there and a timer that keeps firing is a battery cost during
 * a show for a bar nobody can see. The standalone capture is released
 * then too: holding a phone's microphone open behind a backgrounded app
 * is not something to do quietly.
 */
export function useAudioMeter(enabled = true) {
  const [meter, setMeter] = useState(SILENT);
  // A read in flight must not overlap the next tick: the native call
  // clears the peak, so two in flight would race for the same frames.
  const reading = useRef(false);
  // Whether THIS hook opened the standalone capture, so it only ever
  // closes its own.
  const opened = useRef(false);
  const permission = useRef(null);
  const askedOnce = useRef(false);
  const retryAt = useRef(0);

  const askForMicrophone = useCallback(async () => {
    if (permission.current === MIC_BLOCKED) { await openAppSettings(); return; }
    permission.current = await ensureMicPermission();
    retryAt.current = 0;
  }, []);

  useEffect(() => {
    if (!enabled) { setMeter(SILENT); return undefined; }
    let alive = true;
    let timer = null;

    const release = async () => {
      if (!opened.current) return;
      opened.current = false;
      await stopInputMeter().catch(() => {});
    };

    const tick = async () => {
      if (!alive || reading.current) return;
      reading.current = true;
      try {
        const chain = await vocalChainState();
        if (!alive) return;
        if (meterSource(chain) === 'broadcast') {
          // A show has the microphone. Anything this hook opened is
          // already stopping itself natively; tell it so in order, so a
          // later tick does not find two sources half-open.
          await release();
          if (!alive) return;
          setMeter({
            installed: true,
            source: 'broadcast',
            configured: Boolean(chain?.configured),
            level: describeLevel({ peak: chain?.peak ?? 0, rms: chain?.rms ?? 0 }),
            reduction: describeReduction(chain?.reductionDb ?? 0),
            blocked: null,
            capture: 'broadcast',
            frames: 0,
          });
          return;
        }

        const now = Date.now();

        if (permission.current !== MIC_GRANTED) {
          if (now < retryAt.current) return;
          retryAt.current = now + RETRY_MS;
          let state = await micPermissionState();
          if (state !== MIC_GRANTED && !askedOnce.current) {
            askedOnce.current = true;
            state = await ensureMicPermission();
          } else if (state !== MIC_GRANTED && permission.current === MIC_BLOCKED) {
            // Still refused, and we already know it was refused for
            // good: keep saying "open settings" rather than falling back
            // to an Allow button that would do nothing.
            state = MIC_BLOCKED;
          }
          if (!alive) return;
          permission.current = state;
          if (state !== MIC_GRANTED) {
            setMeter({ ...SILENT, source: 'microphone', blocked: describeMicPermission(state) });
            return;
          }
          retryAt.current = 0;
        }

        if (!opened.current) {
          if (now < retryAt.current) return;
          const r = await startInputMeter();
          if (!alive) return;
          if (r?.ok) opened.current = true;
          else {
            retryAt.current = Date.now() + RETRY_MS;
            setMeter({ ...SILENT, source: 'microphone', blocked: describeNoInput(r?.reason) });
            return;
          }
        }

        const s = await inputMeterState();
        if (!alive) return;
        if (!s?.running) {
          // It stopped on its own — a show took the microphone, or the
          // hardware went away. Let a later tick decide afresh rather
          // than assuming which.
          opened.current = false;
          retryAt.current = Date.now() + RETRY_MS;
          setMeter({ ...SILENT, source: 'microphone', blocked: describeNoInput(s?.stoppedBecause) });
          return;
        }
        setMeter({
          installed: Boolean(chain?.installed),
          source: 'microphone',
          configured: Boolean(chain?.configured),
          level: describeLevel({ peak: s?.peak ?? 0, rms: s?.rms ?? 0 }),
          // Nothing is compressing outside the broadcast path, and a
          // reduction bar fed zeros would read as "not compressing yet"
          // as though it had looked.
          reduction: describeReduction(0),
          blocked: null,
          capture: s?.source || 'unknown',
          frames: Number(s?.frames) || 0,
          monitor: { on: Boolean(s?.monitor?.on), stoppedBecause: s?.monitor?.stoppedBecause || null },
        });
      } catch {
        // A meter that cannot be read is a meter that shows nothing. It
        // is never a reason to interrupt what the artist is doing.
        if (alive) setMeter(SILENT);
      } finally {
        reading.current = false;
      }
    };

    const start = () => { if (!timer) { timer = setInterval(tick, METER_POLL_MS); tick(); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };

    start();
    const away = AppState.addEventListener('change', (state) => {
      if (state === 'active') { retryAt.current = 0; start(); } else { stop(); release(); setMeter(SILENT); }
    });

    return () => { alive = false; stop(); release(); away.remove(); };
  }, [enabled]);

  // Memoised: screens put this object in effect dependencies, and a new
  // object on every render would make each of those effects run on
  // every render.
  return useMemo(() => ({ ...meter, askForMicrophone }), [meter, askForMicrophone]);
}

// ── One meter for a screen, without redrawing the screen ───────
//
// The meter changes ten times a second. Settings → Audio called
// useAudioMeter() at the top of the screen, so the whole screen (seven
// groups of controls, every stepper, the delay check, the readout) was
// redrawn ten times a second to move one bar. With a backing track
// playing as well, that is what Korey felt on 1 December as buttons that
// did not answer.
//
// A provider holds the meter and the screen is passed through it as
// `children`. React does not redraw children whose elements have not
// changed, so when the meter ticks only the components that ASK for it
// (useMeter) redraw: the bar, the level line, the switch. Kit Check
// already does the equivalent by keeping its meter inside its mic row.
const MeterContext = createContext(SILENT);

export function AudioMeterProvider({ enabled = true, children }) {
  const meter = useAudioMeter(enabled);
  return createElement(MeterContext.Provider, { value: meter }, children);
}

/** The meter for this screen. Only use it in a small component: whatever calls this redraws ten times a second. */
export const useMeter = () => useContext(MeterContext);

// ── An emulator's microphone ───────────────────────────────────
// An Android emulator delivers a steady stream of perfect silence until
// "Virtual microphone uses host audio input" is switched on in its
// settings, and it forgets that switch every time it restarts. On a
// real phone "no signal" means a covered or muted microphone; on an
// emulator it nearly always means this, so the screen says this.
export const IS_EMULATOR = Device.isDevice === false;
export const EMULATOR_MIC_HINT = 'This is an emulator. Open its settings (the three dots), choose Microphone, and switch on "Virtual microphone uses host audio input". It resets each time the emulator restarts.';

/** True when frames are arriving and there is nothing whatsoever in them. */
export const meterIsDigitallySilent = (meter) => Boolean(meter)
  && meter.source === 'microphone' && !meter.blocked && meter.frames > 0
  && !(Number.isFinite(meter.level?.peakDb) && meter.level.peakDb > -90);
