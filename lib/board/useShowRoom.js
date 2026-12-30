'use client';
// lib/board/useShowRoom.js — the show's room, joined to watch.
//
// The board draws what viewers see and every camera that is sending, so
// it joins the show's room the way a viewer's page would: it receives,
// and sends nothing. The connection is this hook's alone. When the same
// computer is also performing, that is a second connection
// (lib/artistPublish.js), and the main camera in the board's windows is
// the picture as it arrived in the room, not as it left the lens. A
// controller should judge what reached the show.
//
// Tries again after a wait that grows to eight seconds and never gives
// up: a board that stopped trying would leave a show with no hands on it.
//
// `allSlots` is for a Versus: the stage is both artists, so the board
// needs both artists' cameras to draw what viewers see.
//
// `withVoices` is for a group show: the artists talk to each other, so
// this connection also hands back each performer's sound
// (components/artist/board/GroupVoices.jsx plays it). Only the device a
// seat performs from ('contestant-…') has a voice; a paired camera has none.
import { useEffect, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { slotOfIdentity, isPerformerIdentity } from '../player/liveRoomRules';
import { readProgramNote } from '../program';

export function useShowRoom({ roomName, slot = 'a', onNote = null, allSlots = false, withVoices = false } = {}) {
  const [cameras, setCameras] = useState([]);   // [{ identity, track }]
  const [voices, setVoices] = useState([]);     // [{ identity, track }], a group show only
  const [linkState, setLinkState] = useState('connecting');
  useEffect(() => {
    if (!roomName) return undefined;
    let alive = true; let room = null; let timer = null; let attempt = 0;
    const readCameras = () => {
      if (!alive || !room) return;
      const out = [];
      room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => {
        if (pub.track && !pub.isMuted && pub.source === Track.Source.Camera && (allSlots || (slotOfIdentity(p.identity) || 'a') === slot)) out.push({ identity: p.identity, track: pub.track });
      }));
      setCameras((cur) => (cur.length === out.length && cur.every((c, i) => c.identity === out[i].identity && c.track === out[i].track) ? cur : out));
      if (!withVoices) return;
      const heard = [];
      room.remoteParticipants.forEach((p) => { if (isPerformerIdentity(p.identity)) p.audioTrackPublications.forEach((pub) => { if (pub.track) heard.push({ identity: p.identity, track: pub.track }); }); });
      setVoices((cur) => (cur.length === heard.length && cur.every((c, i) => c.identity === heard[i].identity && c.track === heard[i].track) ? cur : heard));
    };
    const readNote = () => { if (alive && room?.metadata) onNote?.(readProgramNote(room.metadata)); };
    let connect = null;
    const again = () => { clearTimeout(timer); timer = setTimeout(() => connect?.(), Math.min(8000, 500 * 2 ** Math.min(attempt++, 4))); };
    connect = async () => {
      try {
        const res = await fetch(`/api/token?room=${encodeURIComponent(roomName)}&identity=${encodeURIComponent(`controller-${slot}-${Math.random().toString(36).slice(2, 10)}`)}`);
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.token) throw new Error('no token');
        const r = new Room({ adaptiveStream: false });
        for (const e of [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected]) r.on(e, readCameras);
        r.on(RoomEvent.RoomMetadataChanged, readNote);
        r.on(RoomEvent.Reconnecting, () => alive && setLinkState('reconnecting'));
        r.on(RoomEvent.Reconnected, () => { if (alive) { setLinkState('live'); readCameras(); readNote(); } });
        r.on(RoomEvent.Disconnected, () => { if (!alive || room !== r) return; room = null; setLinkState('reconnecting'); setCameras([]); setVoices([]); again(); });
        await r.connect(body.url, body.token);
        if (!alive) { r.disconnect(); return; }
        room = r; attempt = 0; setLinkState('live'); readCameras(); readNote();
      } catch { if (alive) { setLinkState('reconnecting'); again(); } }
    };
    connect();
    return () => { alive = false; clearTimeout(timer); const r = room; room = null; r?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomName, slot, allSlots, withVoices]);
  return { cameras, voices, linkState };
}
