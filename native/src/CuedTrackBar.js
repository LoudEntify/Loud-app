// The cued backing track, with play and pause, for the screens where an
// artist sets their sound: Settings → Audio and Kit Check.
//
// Studio library is where a track is chosen and cued, and it has its
// own player. But the place a voice is tuned is not the place a track
// is chosen, and tuning a voice against silence is half the job: with
// this and "Hear yourself" on, the artist hears both together.
//
// A view of the shared transport (src/backingTrackHost.js), like every
// other one: it owns nothing, so a track started here is the track the
// console and the studio show playing.
import { View } from 'react-native';
import { Text } from './ui/Text';
import { Button } from './ui/Button';
import { space, text, textOnDark } from './ui/tokens';
import { useBackingTrack } from './backingTrack';
import { TrackReadout } from './TrackReadout';

export function CuedTrackBar({ dark = false, emptyHint = null }) {
  const backing = useBackingTrack();
  const t = backing.transport;
  const type = dark ? textOnDark : text;

  if (t.state === 'empty') {
    return emptyHint ? <Text style={type.supporting} testID="cued-track-bar-empty">{emptyHint}</Text> : null;
  }

  const quiet = dark ? 'quietDark' : 'quiet';
  return (
    <View style={{ gap: space.s }} testID="cued-track-bar">
      <TrackReadout dark={dark} prefix="Backing track: " testID="cued-track-bar-readout" />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button kind={quiet} size="medium" style={{ flex: 1 }} onPress={backing.togglePlay} testID="cued-track-bar-play">
          {t.state === 'playing' ? 'Pause track' : t.state === 'ended' ? 'Play track again' : 'Play track'}
        </Button>
        <Button kind={quiet} size="medium" style={{ flex: 1 }} onPress={() => backing.seek(0)} testID="cued-track-bar-restart">
          Back to start
        </Button>
      </View>
      {backing.error ? <Text style={[type.supporting, { fontSize: dark ? 14 : 15 }]}>{backing.error}</Text> : null}
    </View>
  );
}
