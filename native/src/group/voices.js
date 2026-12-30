// native/src/group/voices.js — who this phone hears in a group show.
//
// On the phone a subscribed sound simply plays, so the rule is applied
// to the subscription itself: the same rule the finished show follows
// (lib/pipeline/groupShow.js soundOnAir). Everybody while they talk;
// only the performer while one performs, unless the host has opened it.
// A sound this phone is not meant to hear is not fetched at all.
import { useEffect } from 'react';
import { soundOnAir } from '@loud/lib/pipeline/groupShow.js';
import { slotOfIdentity, isPerformerIdentity } from '@loud/lib/player/liveRoomRules.js';

/** Pure: should this phone hear that seat right now? Never its own. */
export function hears({ mySeat, slot, view, sound }) {
  if (!slot || slot === mySeat) return false;
  return soundOnAir({ mode: 'group', view, slot, sound });
}

export function applyVoices(room, { mySeat, view, sound }) {
  const remotes = room?.remoteParticipants || room?.participants;
  if (!remotes?.forEach) return 0;
  let n = 0;
  remotes.forEach((p) => {
    if (!isPerformerIdentity(p.identity)) return;
    const pubs = p.audioTrackPublications || p.audioTracks;
    if (!pubs?.forEach) return;
    const want = hears({ mySeat, slot: slotOfIdentity(p.identity), view, sound });
    pubs.forEach((pub) => {
      try { if (pub.isSubscribed !== want) pub.setSubscribed?.(want); } catch { /* a publication that has gone */ }
      if (want) n += 1;
    });
  });
  return n;
}

export function useGroupVoices(room, { enabled = true, mySeat, view, sound }) {
  useEffect(() => {
    if (!enabled || !room?.on) return undefined;
    const run = () => applyVoices(room, { mySeat, view, sound });
    const EVENTS = ['trackPublished', 'trackUnpublished', 'participantConnected', 'participantDisconnected', 'connectionStateChanged'];
    for (const e of EVENTS) room.on(e, run);
    run();
    return () => { for (const e of EVENTS) room.off?.(e, run); };
  }, [room, enabled, mySeat, view, sound]);
}
