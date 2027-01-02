// A show's cover: a picture, or a short video that plays round and round.
//
// Korey, 1 Dec, point 8: "once uploaded the video should play from
// beginning to end in a loop, with mute and unmute icon so if the artist
// uses a video to advertise for the show other users and artist can
// hear what is being said or played."
//
// ── THE RULES ─────────────────────────────────────────────────
// A video cover starts silent, always. Sound nobody asked for is the
// quickest way to make someone leave a screen. The speaker button turns
// it on; only one cover is ever heard at a time (lib/coverSound.js), and
// a cover that is not `active` (off screen, or behind another card) is
// paused and gives the sound up.
//
// Whether it is a picture or a video is read from its address
// (lib/showCover.js): the server names every cover by its kind.
//
// A build without the video player (Expo Go, or the app from before
// 1 December) draws nothing for a video cover and says so in words
// rather than failing.
import { useEffect, useSyncExternalStore } from 'react';
import { View, Image, Pressable } from 'react-native';
import { Text } from './ui/Text';
import { color, face, Icon } from './ui';
import { coverKindOfUrl } from '@loud/lib/showCover.js';
import { coverSound } from '@loud/lib/coverSound.js';
import { report } from './report';

let useVideoPlayer = null;
let VideoView = null;
try { ({ useVideoPlayer, VideoView } = require('expo-video')); } catch { /* a build without the video player */ }

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };

function SoundButton({ on, onPress, corner = 'bottomRight' }) {
  // A corner by name, or the exact place as a style when a screen has other things in the corners.
  const place = typeof corner === 'object' && corner ? corner
    : corner === 'topRight' ? { right: 10, top: 10 } : corner === 'bottomLeft' ? { left: 10, bottom: 10 } : { right: 10, bottom: 10 };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? 'Turn the sound off' : 'Turn the sound on'}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      hitSlop={6}
      testID="cover-sound"
      style={({ pressed }) => [{ position: 'absolute', width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(1,22,39,0.72)', opacity: pressed ? 0.8 : 1 }, place]}
    >
      {on ? <Icon.Sound size={22} color={color.porcelain} /> : <Icon.SoundOff size={22} color={color.porcelain} />}
    </Pressable>
  );
}

function CoverVideo({ url, active, fit, soundCorner, soundKey }) {
  const key = soundKey || url;
  const heard = useSyncExternalStore(coverSound.subscribe, () => coverSound.isOn(key));
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
  });

  useEffect(() => {
    if (!player) return;
    try { if (active) player.play(); else player.pause(); } catch { /* the player has gone */ }
    if (!active) coverSound.release(key);
  }, [player, active, key]);

  useEffect(() => { try { if (player) player.muted = !heard; } catch { /* the player has gone */ } }, [player, heard]);

  // What the player says happened to this cover, kept so a cover that
  // does not play can be read about afterwards (src/report.js). On 2 Dec
  // staging showed a phone asking for one cover video nine times in six
  // seconds, and nothing recorded why.
  useEffect(() => {
    if (!player?.addListener) return undefined;
    const tail = String(url || '').slice(-24);
    let sub = null;
    try {
      sub = player.addListener('statusChange', (e) => {
        report('cover_video', { status: String(e?.status || ''), error: e?.error?.message ? String(e.error.message) : undefined, cover: tail });
      });
    } catch { /* an older player without events */ }
    return () => { try { sub?.remove?.(); } catch { /* gone */ } };
  }, [player, url]);

  // Leaving the screen gives the sound up.
  useEffect(() => () => coverSound.release(key), [key]);

  return (
    <>
      <VideoView
        player={player}
        style={FILL}
        contentFit={fit}
        nativeControls={false}
        // Android: drawn in the view tree, so the words and buttons over
        // a cover sit on top of it and rounded corners clip it.
        surfaceType="textureView"
        allowsPictureInPicture={false}
        accessibilityLabel="The show's cover video"
      />
      <SoundButton on={heard} onPress={() => coverSound.toggle(key)} corner={soundCorner} />
    </>
  );
}

/**
 * @param url          the cover's address, or nothing
 * @param active       false pauses a video and gives up its sound (a card that is not the one on screen)
 * @param fit          'cover' fills and crops, 'contain' shows it all
 * @param soundCorner  where the speaker button goes: 'bottomRight' | 'topRight' | 'bottomLeft', or a style such as { left: 16, top: 52 }
 * @param soundKey     set when one cover is drawn in two places that should not share a button's state
 *
 * Draws nothing when there is no cover, so whatever is underneath shows.
 */
export function ShowCover({ url, style, active = true, fit = 'cover', soundCorner = 'bottomRight', soundKey = null }) {
  const kind = coverKindOfUrl(url);
  if (!kind) return null;
  return (
    <View style={[{ overflow: 'hidden', backgroundColor: color.inkDeep }, style]} testID="show-cover">
      {kind === 'picture' ? (
        <Image source={{ uri: url }} style={FILL} resizeMode={fit === 'contain' ? 'contain' : 'cover'} accessibilityLabel="The show's cover" />
      ) : useVideoPlayer && VideoView ? (
        <CoverVideo url={url} active={active} fit={fit} soundCorner={soundCorner} soundKey={soundKey} />
      ) : (
        <View style={[FILL, { alignItems: 'center', justifyContent: 'center', padding: 12 }]}>
          <Text style={{ fontFamily: face.regular, fontSize: 14, color: 'rgba(253,255,252,0.7)', textAlign: 'center' }}>This show has a cover video. Update the app to play it.</Text>
        </View>
      )}
    </View>
  );
}

/**
 * A small still for a list row. A picture cover is shown; a video cover
 * is a tile with a play mark, because a row of playing videos is a
 * phone working hard for nobody. Draws nothing when there is no cover.
 */
export function CoverThumb({ url, size = 56 }) {
  const kind = coverKindOfUrl(url);
  if (!kind) return null;
  const box = { width: size, height: size, borderRadius: 10, overflow: 'hidden', backgroundColor: color.inkDeep, alignItems: 'center', justifyContent: 'center' };
  if (kind === 'picture') return <Image source={{ uri: url }} style={box} resizeMode="cover" accessibilityLabel="The show's cover" />;
  return <View style={box} accessibilityLabel="This show has a cover video"><Icon.Play size={22} color={color.porcelain} /></View>;
}
