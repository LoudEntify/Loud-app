// The part of a backing track's display that moves: the line that says
// where it is, and the bar.
//
// A component of its own for one reason. It is the only thing on any
// screen that needs to redraw as the playhead moves, so it is the only
// thing that subscribes to the playhead (useTrackPosition). The screen
// around it stays still while a track plays, which is what keeps its
// buttons answering. src/trackController.js has the story.
import { View } from 'react-native';
import { Text } from './ui/Text';
import { color, text, textOnDark } from './ui/tokens';
import { describeTransport, formatClock, canDropCue } from '@loud/lib/audio/tracks.js';
import { useTrackPosition } from './backingTrack';

/**
 * @param dark     on an ink background
 * @param prefix   words before the transport line, e.g. "Backing track: "
 * @param cueHint  also say that a cue dropped now lands at the playhead
 * @param titleStyle  style for the transport line, when a screen wants it larger
 */
export function TrackReadout({ dark = false, prefix = '', cueHint = false, titleStyle = null, testID = 'track-readout' }) {
  const t = useTrackPosition();
  if (t.state === 'empty') return null;
  const type = dark ? textOnDark : text;
  const at = t.durationS > 0 ? Math.min(100, (t.positionS / t.durationS) * 100) : 0;
  return (
    <View style={{ gap: 6 }} testID={testID}>
      <Text style={titleStyle || [type.supporting, { fontSize: dark ? 14 : 15 }]} accessibilityLiveRegion="polite" testID={`${testID}-line`}>
        {prefix}{describeTransport(t)}
      </Text>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: dark ? 'rgba(253,255,252,0.18)' : 'rgba(1,22,39,0.12)', overflow: 'hidden' }}>
        <View style={{ width: `${at}%`, height: '100%', backgroundColor: color.teal }} />
      </View>
      {cueHint ? (
        <Text style={type.supporting} testID={`${testID}-clock`}>
          {formatClock(t.positionS)} of {formatClock(t.durationS)}
          {canDropCue(t) ? ' · a cue dropped now lands here' : ''}
        </Text>
      ) : null}
    </View>
  );
}
