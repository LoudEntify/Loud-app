// The level bar: what a microphone is hearing, drawn so a person can
// read it.
//
// ── WHY IT IS A COMPONENT OF ITS OWN ──────────────────────────
// Korey, 30 Nov: "On Kit check the audio signal indicator does not show
// signs audio is entering."
//
// Kit Check had no indicator. Settings → Audio had a bar; Kit Check, the
// screen an artist actually stands at before a show, had a line of text
// and a coloured dot. So even with sound arriving there was nothing on
// that screen that moved. This is the one bar, used by both.
//
// ── WHY IT DOES NOT JUST DRAW THE NUMBER IT IS GIVEN ──────────
// The native meter reports the level of the last 10 ms of audio. Drawn
// directly, the bar sits on the floor between syllables and twitches up
// on each one, which reads as a fault. Every hardware meter rises at
// once and falls slowly for this reason. The fall rate is
// meterBallistics() in lib/audio/meter.js, so the browser can use the
// same one.
//
// The notch is the peak, held for a moment, because the loudest syllable
// is the one that distorts and it is gone before anyone could see it.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { meterBallistics } from '@loud/lib/audio/meter.js';
import { color, radius } from './tokens';

/** How long the peak notch stays where the loudest moment put it. */
const PEAK_HOLD_MS = 1200;

export function LevelMeter({ level, dark = false, height = 10, testID }) {
  const [shown, setShown] = useState({ bar: 0, peak: 0 });
  const last = useRef({ at: 0, peakAt: 0 });

  useEffect(() => {
    const now = Date.now();
    const dt = last.current.at ? now - last.current.at : 0;
    last.current.at = now;
    setShown((s) => {
      const bar = meterBallistics(s.bar, level?.fraction ?? 0, dt);
      let peak = s.peak;
      const incoming = level?.peakFraction ?? 0;
      if (incoming >= peak) { peak = incoming; last.current.peakAt = now; }
      else if (now - last.current.peakAt > PEAK_HOLD_MS) peak = meterBallistics(peak, incoming, dt);
      return { bar, peak };
    });
  }, [level]);

  const fill = level?.band === 'clipping' || level?.band === 'hot' ? color.red
    : level?.band === 'good' ? color.teal
    : color.orange;
  const trough = dark ? 'rgba(253,255,252,0.16)' : 'rgba(1,22,39,0.12)';
  const notch = dark ? color.porcelain : color.ink;

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, borderRadius: radius.pill, backgroundColor: trough, overflow: 'hidden' }}
    >
      <View style={{ width: `${Math.min(100, shown.bar * 100)}%`, height: '100%', backgroundColor: fill }} />
      {shown.peak > 0.01 ? (
        <View style={{ position: 'absolute', left: `${Math.min(99, shown.peak * 100)}%`, top: 0, bottom: 0, width: 2, backgroundColor: notch }} />
      ) : null}
    </View>
  );
}
