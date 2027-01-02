// The "Hear yourself" switch, as Settings → Audio and Kit Check both
// draw it. One component, so the two screens cannot drift: Korey asked
// for the same toggle in both places (30 Nov).
import { View } from 'react-native';
import { Text } from './ui/Text';
import { Toggle, Button } from './ui/Button';
import { space, text, textOnDark } from './ui/tokens';
import { MONITOR_TITLE } from '@loud/lib/audio/monitor.js';
import { useVoiceMonitor } from './voiceMonitor';

export function HearYourself({ meter, dark = false, ensureChain = null }) {
  const monitor = useVoiceMonitor(meter, { ensureChain });
  const t = dark ? textOnDark : text;
  return (
    <View style={{ gap: 6 }} testID="hear-yourself">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[t.rowTitle, dark ? { fontSize: 17 } : null]}>{MONITOR_TITLE}</Text>
          <Text style={[t.supporting, { fontSize: dark ? 14 : 15 }]} accessibilityLiveRegion="polite" testID="hear-yourself-line">
            {monitor.line}
          </Text>
        </View>
        <Toggle
          dark={dark}
          value={monitor.on}
          disabled={!monitor.available}
          onValueChange={monitor.toggle}
          label={MONITOR_TITLE}
          testID="hear-yourself-switch"
        />
      </View>
      {monitor.confirmLabel ? (
        <Button kind={dark ? 'quietDark' : 'quiet'} size="medium" onPress={monitor.confirm} testID="hear-yourself-confirm">
          {monitor.confirmLabel}
        </Button>
      ) : null}
    </View>
  );
}
