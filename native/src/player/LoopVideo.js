// native/src/player/LoopVideo.js — a video file, looping, tap to pause.
// Used by the replay reel and by Discover.
import { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/Text';
import { color, face } from '../ui/tokens';
import { overPicture } from '../ui/Float';

let useVideoPlayer = null;
let VideoView = null;
try { ({ useVideoPlayer, VideoView } = require('expo-video')); } catch { /* a build without the video player */ }

export const CAN_PLAY = Boolean(VideoView);
const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };

/** Only mounted for the one video in front. */
export function LoopVideo({ url, sound, portrait = true, positionRef = null, onPlaying, onFailed, testID = 'reel-video' }) {
  const [paused, setPaused] = useState(false);
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.5;
    p.play();
  });

  useEffect(() => { try { player.muted = !sound; } catch { /* the player has gone */ } }, [player, sound]);
  useEffect(() => { try { if (paused) player.pause(); else player.play(); } catch { /* the player has gone */ } }, [player, paused]);
  useEffect(() => { onPlaying?.(!paused); return () => onPlaying?.(false); }, [paused]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const subs = [];
    try {
      subs.push(player.addListener('timeUpdate', (e) => { if (positionRef) positionRef.current = Math.round((e?.currentTime || 0) * 1000); }));
      subs.push(player.addListener('statusChange', (e) => { if (e?.status === 'error') onFailed?.(); }));
    } catch { /* an older player without events */ }
    return () => subs.forEach((s) => { try { s.remove(); } catch { /* gone */ } });
  }, [player]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={paused ? 'Play' : 'Pause'} onPress={() => setPaused((p) => !p)} style={FILL} testID={testID}>
      <View pointerEvents="none" style={FILL}>
        {/* A texture view moves with the list it is in; the default surface
            view stays put while the page is dragged. */}
        <VideoView player={player} style={FILL} contentFit={portrait ? 'cover' : 'contain'} nativeControls={false} surfaceType="textureView" />
      </View>
      {paused ? (
        <View pointerEvents="none" style={[FILL, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={[{ fontFamily: face.bold, fontWeight: '700', fontSize: 22, color: color.porcelain }, overPicture]}>Paused. Tap to play.</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
