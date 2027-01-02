// native/src/console/PerformBar.js — Perform, and End performance, on
// the phone.
//
// Korey, 20 Dec 2026: "let us have an active perform button. So we can
// differentiate when an artist performs from when they are talking ...
// when the performance ends the artist can tap end performance to end
// that performance session. This is different from end show." And:
// "when artist tap perform they can choose if they want to use a saved
// cue, auto director, or manual director."
//
// The same three states as the website's bar
// (components/artist/board/PerformBar.jsx): a Perform button; the one
// question it asks; and, while a performance is on, which one it is, how
// long it has run, and End performance. The rules are the programme's
// (lib/program.js) and the words are lib/director/performances.js, so
// the phone and the website cannot say different things.
import { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/Text';
import { color, face, space } from '../ui';
import { PERFORM_CHOICES, performClock, performLine } from '@loud/lib/director/performances.js';
import { FloatPressable, glow } from '../ui/Float';

/**
 * @param program     what is on air (lib/program.js), with its `perf`
 * @param cameras     how many cameras are sending
 * @param cueBlocked  why "My saved cuts" cannot be chosen, or null
 * @param onStart     (direction) => void
 * @param onEnd       () => void
 * @param onAsk       () => void, to ask who cuts somewhere else (a sheet)
 * @param line        also say, in a sentence, who is cutting
 * @param compact     the short row for the performer's screen
 */
/** The three answers, as buttons. Used inside the bar on the controller page, and in a sheet on the performer's screen. */
export function PerformChoices({ cueBlocked = null, onStart }) {
  return (
    <View style={{ gap: space.s }}>
      {PERFORM_CHOICES.map((c) => {
        const blocked = c.key === 'cue' ? cueBlocked : null;
        return (
          <Pressable key={c.key} accessibilityRole="button" accessibilityLabel={`${c.label}. ${blocked || c.line}`} accessibilityState={{ disabled: Boolean(blocked) }} disabled={Boolean(blocked)}
            onPress={() => onStart(c.key)} testID={`perform-${c.key}`}
            style={{ minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: 'rgba(253,255,252,0.12)', justifyContent: 'center', opacity: blocked ? 0.5 : 1 }}>
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 16, color: color.porcelain }}>{c.label}</Text>
            <Text style={{ fontFamily: face.regular, fontSize: 13, color: 'rgba(253,255,252,0.85)' }}>{blocked || c.line}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * `onAsk`, when given, is called by the Perform button in place of
 * opening the three answers inside the bar: the performer's screen has
 * comments and actions where they would open, so it asks in a sheet.
 */
export function PerformBar({ program, cameras = 2, cueBlocked = null, onStart, onEnd, onAsk = null, line = false, compact = false, style = null }) {
  const perf = program?.perf || { on: false, n: 0 };
  const [asking, setAsking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (perf.on) setAsking(false); }, [perf.on]);
  useEffect(() => {
    if (!perf.on) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [perf.on, perf.n]);

  const panel = { borderRadius: 14, backgroundColor: 'rgba(1,22,39,0.92)', padding: space.s, gap: space.s };
  return (
    <View style={style} testID="perform-bar">
      {perf.on ? (
        <View style={[panel, { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: color.teal }, compact ? { paddingVertical: 2, paddingRight: 2, paddingLeft: 12 } : null]}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.teal }} />
          {/* On the performer's screen there is room for one short row
              between the top bar and the on-air label, so the clock goes
              under the name instead of beside it. */}
          {compact ? (
            <View style={{ flex: 1 }} testID="perform-status" accessibilityLiveRegion="polite" accessibilityLabel={`Performance ${perf.n}, ${performClock(perf, now)}`}>
              <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 12, letterSpacing: 0.5, color: color.porcelain }} numberOfLines={1}>{`PERFORMANCE ${perf.n}`}</Text>
              <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 15, color: color.porcelain }} numberOfLines={1}>{performClock(perf, now)}</Text>
            </View>
          ) : (
            <Text style={{ flex: 1, fontFamily: face.bold, fontWeight: '700', fontSize: 14, letterSpacing: 0.5, color: color.porcelain }} numberOfLines={1} testID="perform-status" accessibilityLiveRegion="polite">
              {`PERFORMANCE ${perf.n} · ${performClock(perf, now)}`}
            </Text>
          )}
          <FloatPressable accessibilityRole="button" accessibilityLabel="End performance" onPress={() => onEnd()} testID="perform-end"
            style={{ minHeight: compact ? 44 : 48, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', ...glow('red', { radius: 12, strong: true }) }}>
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 15, color: color.porcelain }} numberOfLines={1}>End performance</Text>
          </FloatPressable>
        </View>
      ) : asking ? (
        <View style={panel}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 12, letterSpacing: 1.1, color: 'rgba(253,255,252,0.85)' }}>WHO CUTS THIS PERFORMANCE</Text>
          <PerformChoices cueBlocked={cueBlocked} onStart={onStart} />
          <Pressable accessibilityRole="button" onPress={() => setAsking(false)} testID="perform-cancel" style={{ minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 14, justifyContent: 'center' }}>
            <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.porcelain }}>Not yet</Text>
          </Pressable>
        </View>
      ) : (
        <FloatPressable accessibilityRole="button" accessibilityLabel="Perform. Starts a performance" onPress={() => (onAsk ? onAsk() : setAsking(true))} testID="perform-go"
          style={{ minHeight: 48, alignSelf: 'flex-start', paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', ...glow('teal', { radius: 14, strong: true }) }}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 17, color: color.porcelain }}>Perform</Text>
        </FloatPressable>
      )}
      {line ? <Text style={{ fontFamily: face.regular, fontSize: 14, color: 'rgba(253,255,252,0.85)', marginTop: space.sm }} testID="perform-line">{performLine(program, { cameras })}</Text> : null}
    </View>
  );
}
