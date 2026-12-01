// Every camera sending in a room, kept up to date.
//
// A LiveKit room is a mutable object, not React state: a camera joining
// or dropping changes nothing React can see. ui/Stage.js listens for the
// same events for the same reason. Without this, kit check would show
// the cameras that were there when it opened, and a phone paired a
// minute later would never appear.
import { useEffect, useReducer } from 'react';
import { camerasInRoom } from '../ui';

const EVENTS = [
  'trackSubscribed', 'trackUnsubscribed', 'trackPublished', 'trackUnpublished',
  'localTrackPublished', 'localTrackUnpublished',
  'trackMuted', 'trackUnmuted',
  'participantConnected', 'participantDisconnected',
  'connectionStateChanged',
];

export function useRoomCameras(room) {
  const [, bump] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!room?.on) return undefined;
    for (const e of EVENTS) room.on(e, bump);
    bump();
    return () => { for (const e of EVENTS) room.off?.(e, bump); };
  }, [room]);
  return camerasInRoom(room);
}
