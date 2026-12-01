// expo-video, as far as a layout check needs it: a player that remembers
// what it was told, and a box where the picture would be.
import React from 'react';
import { View } from 'react-native';
export function useVideoPlayer(source, setup) {
  const ref = React.useRef(null);
  if (!ref.current) {
    const p = { source, loop: false, muted: false, playing: false, play() { p.playing = true; }, pause() { p.playing = false; } };
    setup?.(p);
    (globalThis.__players = globalThis.__players || []).push(p);
    ref.current = p;
  }
  return ref.current;
}
export function VideoView({ style }) { return <View style={[style, { backgroundColor: '#35506a' }]} testID="video-view" />; }
