// livekit-client, for the layout walk.
//
// With nothing said, a room that never connects, so the viewer's screen
// sits at "Connecting to the show" with everything else drawn over it.
// With __phone.remotes set (a list of identities, possibly empty) it
// connects, and those are the cameras in it. __phone.roomNote is the
// room's note. __room.set({ remotes, note }) changes either afterwards
// and tells the app the way LiveKit would. The player on the website is
// walked in liveroom/ against a fuller pretend.
const P = () => (globalThis.__phone || {});
export const RoomEvent = new Proxy({}, { get: (_, k) => String(k) });
export const Track = { Source: { Camera: 'camera' }, Kind: { Audio: 'audio', Video: 'video' } };
const mkPart = (identity) => {
  const pub = { kind: 'video', track: { name: identity, sid: `TR_${identity}`, mediaStreamTrack: { id: `mst-${identity}`, remote: true, _peerConnectionId: 1 } }, trackSid: `TR_${identity}`, isMuted: false, isSubscribed: true, setSubscribed() {}, setVideoQuality() {} };
  return { identity, videoTrackPublications: new Map([[pub.trackSid, pub]]), trackPublications: new Map([[pub.trackSid, pub]]) };
};
export class Room {
  constructor() { this.remoteParticipants = new Map(); this.metadata = ''; this.handlers = {}; }
  on(e, f) { (this.handlers[e] = this.handlers[e] || []).push(f); return this; }
  off(e, f) { this.handlers[e] = (this.handlers[e] || []).filter((x) => x !== f); return this; }
  emit(e, ...a) { (this.handlers[e] || []).forEach((f) => f(...a)); }
  async connect() {
    if (!Array.isArray(P().remotes)) return new Promise(() => {});
    this.remoteParticipants = new Map(P().remotes.map((id) => [id, mkPart(id)]));
    this.metadata = P().roomNote || '';
    globalThis.__viewerRoom = this;
    this.set = ({ remotes, note } = {}) => {
      if (remotes) { this.remoteParticipants = new Map(remotes.map((id) => [id, mkPart(id)])); this.emit('TrackSubscribed'); }
      if (note !== undefined) { this.metadata = note; this.emit('RoomMetadataChanged', note); }
    };
    return undefined;
  }
  async disconnect() { this.emit('Disconnected'); }
}
