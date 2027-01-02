// Sync headphones: the delay check, as its own screen inside kit check.
//
// Korey, 1 Dec: "we need to have a sync headphones UI too that is
// functional."
//
// The measurement already existed and already worked: twelve clicks,
// the artist answers each one out loud, and the gap between click and
// voice is how late their earphones run (src/syncCalibration.js, rules
// in lib/audio/sync.js). An accepted run is kept on the device and the
// mixer lines the track up to it from that moment (src/headphoneDelay.js).
// What it lacked was a place in kit check: it lived three screens away
// in Settings, and the kit check row could only say "run the delay
// check in Settings, Audio".
//
// This draws the same run. It decides nothing: the count comes from
// the phone, the verdict and its words from describeCalibration.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/Text';
import { color, face } from '../ui';
import { REP_COUNT } from '@loud/lib/audio/sync.js';
import { stampText } from '@loud/lib/kitSetup.js';
import { runSyncCalibration, cancelSyncCalibration } from '../syncCalibration';
import { saveHeadphoneDelay, clearHeadphoneDelay, useHeadphoneDelay } from '../headphoneDelay';
import { OldAppNotice } from '../OldAppNotice';
import { Panel, Pill, Mark, kitText, LINE } from './KitChrome';

const IDLE = { phase: 'idle', rep: 0, of: REP_COUNT, described: null, error: null, kept: false };

export function SyncHeadphones({ onDone }) {
  const [sync, setSync] = useState(IDLE);
  const stored = useHeadphoneDelay();
  // A run that is still going when this screen is left must be stopped:
  // otherwise the clicks carry on in the artist's ears on the next step.
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; if (running.current) cancelSyncCalibration().catch(() => {}); }, []);

  const start = useCallback(async () => {
    running.current = true;
    setSync({ ...IDLE, phase: 'running' });
    const r = await runSyncCalibration({
      onRep: (rep, of) => { if (alive.current) setSync((s) => (s.phase === 'running' ? { ...s, rep: rep + 1, of: of || REP_COUNT } : s)); },
    });
    running.current = false;
    if (!alive.current) return;
    if (!r.ok) { setSync({ ...IDLE, error: r.error }); return; }
    // An accepted run is kept and applied from this moment. One that was
    // not accepted changes nothing: whatever was measured before stays,
    // because a failed re-run is not evidence the old number was wrong.
    const kept = await saveHeadphoneDelay(r.result);
    if (!alive.current) return;
    setSync({ ...IDLE, phase: 'done', described: r.described, kept: Boolean(kept) });
  }, []);

  const stop = useCallback(async () => {
    running.current = false;
    await cancelSyncCalibration().catch(() => {});
    if (alive.current) setSync(IDLE);
  }, []);

  if (sync.phase === 'running') {
    const of = sync.of || REP_COUNT;
    return (
      <Panel testID="kit-sync-running" style={{ alignItems: 'center' }}>
        <Text style={kitText.body}>Say &quot;bah&quot; on each click</Text>
        <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 64, lineHeight: 68, color: color.porcelain }} accessibilityLiveRegion="polite" testID="kit-sync-count">{Math.min(sync.rep, of)}</Text>
        <Text style={kitText.body}>of {of}</Text>
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: of }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: i < sync.rep - 1 ? color.teal : i === sync.rep - 1 ? color.porcelain : 'rgba(253,255,252,0.25)' }} />
          ))}
        </View>
        <Pill onPress={stop} height={52} style={{ alignSelf: 'stretch' }} testID="kit-sync-stop">Stop</Pill>
      </Panel>
    );
  }

  if (sync.phase === 'done') {
    const d = sync.described || {};
    const good = sync.kept;
    return (
      <Panel testID="kit-sync-done">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Mark mark={good ? (d.wired ? 'warn' : 'ok') : 'warn'} size={36} />
          <Text style={[kitText.title, { fontSize: 24, flex: 1 }]}>{good ? 'In sync' : 'Not measured'}</Text>
        </View>
        <Text style={kitText.body} accessibilityLiveRegion="polite" testID="kit-sync-line">
          {d.line}{good ? ' Your track is lined up to that, so viewers hear your voice and the track together.' : ''}
        </Text>
        {d.action ? <Text style={kitText.small}>{d.action}.</Text> : null}
        {d.note ? <Text style={kitText.small}>{d.note}</Text> : null}
        {good ? <Text style={kitText.small}>Saved on this device, {stampText(stored?.at ?? Date.now())}. Run it again if you change earphones.</Text> : null}
        {!good && stored ? <Text style={kitText.small}>Your earlier measurement of {Math.round(stored.ms)} ms is still in use.</Text> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pill onPress={start} height={52} style={{ flex: 1 }} testID="kit-sync-again">{good ? 'Check again' : 'Try again'}</Pill>
          <Pill kind="go" onPress={onDone} height={52} style={{ flex: 1 }} testID="kit-sync-finish">Done</Pill>
        </View>
      </Panel>
    );
  }

  return (
    <Panel testID="kit-sync-idle">
      <Text style={[kitText.title, { fontSize: 24 }]}>Line your voice up with your track</Text>
      <Text style={kitText.body}>
        Put your earphones in. You will hear {REP_COUNT} clicks. Say &quot;bah&quot; out loud on each one, right on the beat. It takes about eight seconds.
      </Text>
      <Text style={kitText.small}>Do this once for each pair of earphones. Bluetooth needs it most.</Text>
      <OldAppNotice dark />
      {sync.error ? <Text style={[kitText.body, { color: color.orange }]} accessibilityRole="alert" testID="kit-sync-error">{sync.error}</Text> : null}
      {stored ? (
        <>
          <View style={{ height: 1, backgroundColor: LINE }} />
          <Text style={kitText.small} testID="kit-sync-stored">
            In use now: {Math.round(stored.ms)} ms{stored.at ? `, measured ${stampText(stored.at)}` : ''}.
          </Text>
        </>
      ) : null}
      <Pill kind="go" onPress={start} height={56} testID="kit-sync-start">
        <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 19, color: color.porcelain }}>{stored ? 'Measure again' : 'Start'}</Text>
      </Pill>
      {stored ? <Pill onPress={clearHeadphoneDelay} height={44} testID="kit-sync-forget">Forget this measurement</Pill> : null}
    </Panel>
  );
}
