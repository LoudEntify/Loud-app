// The two small things that follow a backing track's playhead through
// its cue sheet. They are here, and not in the screens that use them,
// because a screen must not subscribe to the playhead: it moves four
// times a second, and a whole screen redrawing that often is what
// made the app drag until 1 December (docs/SCALE.md, "On the phone").
// Only these redraw. The rules are lib/cueTake.js.
import { useEffect, useRef } from 'react';
import { Text } from 'react-native';
import { text } from './ui';
import { useTrackPosition } from './backingTrack';
import { playheadMs } from '@loud/lib/audio/tracks.js';
import { CUE_CAMERAS, cueIndexAt, cueToTake, musicMs } from '@loud/lib/cueTake.js';

/**
 * In the show: the director following the track's cue sheet. Draws
 * nothing. Calls `onTake(role)` once for each cue as the track reaches
 * it, while the director is on Auto. `key` it by the track, so a new
 * track starts from before its first cue. `delayMs` is the measured
 * Bluetooth earphone delay, or nothing.
 */
export function CueFollower({ cues, mode, onTake, onCue = null, delayMs = 0 }) {
  const t = useTrackPosition();
  const last = useRef(-1);
  // Where the music is for viewers, not where the playhead is (musicMs).
  const at = musicMs(playheadMs(t), delayMs);
  const playing = t.state === 'playing';
  useEffect(() => {
    const r = cueToTake({ cues, positionMs: at, playing, mode, last: last.current });
    last.current = r.index;
    // `onCue` gets the whole cue, with its technique and its look (14 Dec).
    if (r.take) { if (onCue) onCue(r.cue); else onTake(r.take); }
  }, [cues, at, playing, mode, onTake, onCue]);
  return null;
}

/** On the cue screen: which camera the picture is on at the playhead. */
export function CueNowLine({ cues, delayMs = 0 }) {
  const t = useTrackPosition();
  const i = cueIndexAt(cues, musicMs(playheadMs(t), delayMs));
  const label = i >= 0 ? CUE_CAMERAS.find((c) => c.role === cues[i].slot_role)?.label : null;
  return (
    <Text style={text.supporting} accessibilityLiveRegion="polite" testID="cues-now">
      {cues.length === 0 ? 'Tap a camera when you want the picture to change.' : label ? `At this point the picture is on ${label}.` : 'Before your first cut the picture is on Main.'}
    </Text>
  );
}
