// Counting who is watching, from the phone.
//
// The website has always told the server when its player is playing
// (components/viewer/ShowScreen.jsx, lib/metering.js): that is what the
// "watching" number on a show and the artist's console are counted
// from. The app never did, so a room full of people on phones read as
// nobody. Korey, 1 Dec: "live on Loudentify with viewer count".
//
// The rules are lib/metering.js, unchanged: a 'play' when the picture
// starts, a heartbeat every 15 seconds, and one 'counted' after 30
// seconds of watching. This file is the phone's hands: a timer, a name
// for this device, and the request. It never holds up the picture.
import { useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ViewMeter } from '@loud/lib/metering.js';
import { api } from './api';

const KEY = 'loud.viewerId.v1';
let deviceId = null;

/**
 * A name for this phone as a viewer. Sent only to our own server, never
 * into the room where other people could read it (lib/viewerIdentity.js
 * has the reasoning).
 */
export async function viewerDeviceId() {
  if (deviceId) return deviceId;
  try { deviceId = await AsyncStorage.getItem(KEY); } catch { deviceId = null; }
  if (!deviceId) {
    deviceId = `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    try { await AsyncStorage.setItem(KEY, deviceId); } catch { /* it still counts for this sitting */ }
  }
  return deviceId;
}

/**
 * @param showId       the show being watched
 * @param userId       the signed-in viewer, or null for a guest
 * @param playerState  what the player last reported ('playing', 'buffering', ...), or null when there is no player up
 * @param playerRef    the player, for where the viewer is in the show
 */
export function useViewMeter({ showId, userId = null, playerState, playerRef }) {
  const meter = useRef(null);
  const who = useRef(userId);
  who.current = userId;

  useEffect(() => {
    if (!showId) return undefined;
    if (!meter.current) meter.current = new ViewMeter();
    const vm = meter.current;

    const send = async (events) => {
      if (!events.length) return;
      let at = null;
      try { at = (await playerRef?.current?.positionMs?.()) ?? null; } catch { at = null; }
      const viewerId = await viewerDeviceId();
      api('/api/viewer/metering', {
        method: 'POST',
        body: {
          showId, viewerId, userId: who.current || null,
          events: events.map((event) => ({ event, playbackPositionMs: at, clientTs: new Date().toISOString(), source: playerRef?.current?.kind || 'app' })),
        },
      }).catch(() => {});
    };

    send(vm.onPlayerState(playerState || 'paused'));
    const t = setInterval(() => send(vm.tick()), 1000);
    return () => clearInterval(t);
  }, [showId, playerState, playerRef]);

  // Leaving the screen is the end of this viewer's watching.
  useEffect(() => () => { meter.current?.onPlayerState('paused'); }, []);
}
