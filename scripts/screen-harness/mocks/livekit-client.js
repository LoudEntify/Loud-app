// livekit-client, for the layout walk.
//
// With nothing said, a room that never connects, so the viewer's screen
// sits at "Connecting to the show" with everything else drawn over it.
// With __phone.remotes set (a list of identities, possibly empty) it
// connects, and those are the cameras in it. __phone.roomNote is the
// room's note. __viewerRoom.set({ remotes, note }) changes either
// afterwards and tells the app the way LiveKit would. The player on the
// website is walked in liveroom/ against a fuller pretend.
//
// A room joined with { autoSubscribe: false } (a viewer's player) sends
// nothing until a track is asked for, as the real thing does. The token
// is the room's name: 'show-abc-audience' is the audience room, whose
// only member is the show's final product (__phone.programme, default
// ['program-show-abc']). __rooms lists every room joined, by name.
const P = () => (globalThis.__phone || {});
export const RoomEvent = new Proxy({}, { get: (_, k) => String(k) });
export const Track = { Source: { Camera: 'camera' }, Kind: { Audio: 'audio', Video: 'video' } };
const mkPart = (identity, room) => {
  const real = { name: identity, sid: `TR_${identity}`, mediaStreamTrack: { id: `mst-${identity}`, remote: true, _peerConnectionId: 1 } };
  const part = { identity };
  const pub = { kind: 'video', source: 'camera', track: room.onDemand ? undefined : real, trackSid: `TR_${identity}`, isMuted: false, isSubscribed: !room.onDemand, setVideoQuality() {} };
  pub.setSubscribed = (want) => {
    if (!room.onDemand) return;
    (room.asked = room.asked || []).push([identity, Boolean(want)]);
    setTimeout(() => {
      if (!room.open) return;
      pub.track = want ? real : undefined; pub.isSubscribed = Boolean(want);
      room.emit(want ? 'TrackSubscribed' : 'TrackUnsubscribed', real, pub, part);
    }, 30);
  };
  part.videoTrackPublications = new Map([[pub.trackSid, pub]]);
  part.trackPublications = new Map([[pub.trackSid, pub]]);
  return part;
};
export class Room {
  constructor() { this.remoteParticipants = new Map(); this.metadata = ''; this.handlers = {}; this.open = false; }
  on(e, f) { (this.handlers[e] = this.handlers[e] || []).push(f); return this; }
  off(e, f) { this.handlers[e] = (this.handlers[e] || []).filter((x) => x !== f); return this; }
  emit(e, ...a) { (this.handlers[e] || []).forEach((f) => f(...a)); }
  /** What this connection is being sent. */
  taking() { const out = []; this.remoteParticipants.forEach((p) => p.trackPublications.forEach((pub) => { if (pub.track) out.push(p.identity); })); return out; }
  async connect(_url, token, opts) {
    if (!Array.isArray(P().remotes)) return new Promise(() => {});
    this.onDemand = opts?.autoSubscribe === false;
    this.name = token;
    this.open = true;
    const audience = token === 'show-abc-audience';
    const people = audience ? (P().programme || ['program-show-abc']) : P().remotes;
    this.remoteParticipants = new Map(people.map((id) => [id, mkPart(id, this)]));
    this.metadata = audience ? '' : (P().roomNote || '');
    (globalThis.__rooms = globalThis.__rooms || []).push(this);
    if (!audience) globalThis.__viewerRoom = this;
    this.set = ({ remotes, note } = {}) => {
      if (remotes) {
        const next = new Map();
        for (const id of remotes) next.set(id, this.remoteParticipants.get(id) || mkPart(id, this));
        const gone = [...this.remoteParticipants.keys()].filter((id) => !next.has(id));
        this.remoteParticipants = next;
        this.emit(gone.length ? 'ParticipantDisconnected' : 'ParticipantConnected');
        if (!this.onDemand) this.emit('TrackSubscribed');
      }
      if (note !== undefined) { this.metadata = note; this.emit('RoomMetadataChanged', note); }
    };
    return undefined;
  }
  async disconnect() { const was = this.open; this.open = false; if (was) this.emit('Disconnected'); }
}
