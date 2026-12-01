// livekit-client, for the layout walk: a room that never connects, so
// the viewer's screen sits at "Connecting to the show" with everything
// else drawn over it. The player itself is walked in liveroom/.
export const RoomEvent = new Proxy({}, { get: (_, k) => String(k) });
export const Track = { Source: { Camera: 'camera' }, Kind: { Audio: 'audio', Video: 'video' } };
export class Room {
  constructor() { this.remoteParticipants = new Map(); this.metadata = ''; }
  on() { return this; }
  async connect() { return new Promise(() => {}); }
  async disconnect() {}
}
