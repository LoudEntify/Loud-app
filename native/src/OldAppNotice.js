// "The app on this phone is older than these screens."
//
// Shown on the three screens that use the audio code (Studio library,
// Settings → Audio, Kit Check) when the installed app is missing
// functions they call. modules/loud-camera/index.js has the reason and
// the check. It draws nothing when the app is current, which is the
// normal case and every case on a release build.
import { View } from 'react-native';
import { Text } from './ui/Text';
import { color, space, text, textOnDark } from './ui/tokens';
import { audioAppIsCurrent, OLD_APP_MESSAGE } from '../modules/loud-camera';

export function OldAppNotice({ dark = false }) {
  if (audioAppIsCurrent()) return null;
  const t = dark ? textOnDark : text;
  return (
    <View
      testID="old-app-notice"
      accessibilityRole="alert"
      style={{
        gap: 4,
        padding: space.m,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: color.orange,
        backgroundColor: dark ? 'rgba(255,159,28,0.14)' : 'rgba(255,159,28,0.12)',
      }}
    >
      <Text style={t.rowTitle}>Update needed</Text>
      <Text style={[t.supporting, { fontSize: 15 }]}>{OLD_APP_MESSAGE}</Text>
    </View>
  );
}
