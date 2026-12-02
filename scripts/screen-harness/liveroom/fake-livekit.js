// A pretend LiveKit for the room player's browser check (run.mjs). It
// has rooms, people, cameras and sound, and the test moves them about:
// a camera leaves, the network drops, the room's note changes. The
// pictures are real <video> streams (a coloured canvas per camera) and
// the sound is a real, very quiet tone, so the browser's own rules
// about playing sound apply exactly as they would to a show.
export const RoomEvent = {
  TrackSubscribed: 'trackSubscribed', TrackUnsubscribed: 'trackUnsubscribed', TrackMuted: 'trackMuted', TrackUnmuted: 'trackUnmuted',
  ParticipantDisconnected: 'participantDisconnected', RoomMetadataChanged: 'roomMetadataChanged',
  AudioPlaybackStatusChanged: 'audioPlaybackStatusChanged', Reconnecting: 'reconnecting', Reconnected: 'reconnected', Disconnected: 'disconnected',
};
export const Track = { Source: { Camera: 'camera' }, Kind: { Audio: 'audio', Video: 'video' } };

const W = (globalThis.__world = globalThis.__world || { rooms: [], down: false, people: [], metadata: '' });

function pictureFor(identity) {
  const c = document.createElement('canvas'); c.width = 90; c.height = 160;
  const g = c.getContext('2d');
  let n = 0;
  const paint = () => { g.fillStyle = identity.includes('-b-') ? '#ff9f1c' : identity.includes('close') ? '#e71d36' : identity.includes('side') ? '#6a4c93' : '#2ec4b6'; g.fillRect(0, 0, 90, 160); g.fillStyle = '#011627'; g.fillRect((n += 3) % 90, 70, 12, 12); };
  paint(); setInterval(paint, 100);
  return c.captureStream(10);
}
let ctx = null;
function toneStream() {
  ctx = ctx || new AudioContext();
  const osc = ctx.createOscillator(); const gain = ctx.createGain(); gain.gain.value = 0.0005;
  const out = ctx.createMediaStreamDestination(); osc.connect(gain).connect(out); osc.start();
  return out.stream;
}

/** Someone in the show: `camera` and `mic` say what they send. */
export function person(identity, { camera = true, mic = false, lateMs = 0 } = {}) {
  const pubs = new Map();
  if (camera) {
    const stream = pictureFor(identity);
    // `lateMs`: a camera whose first frame takes that long to arrive,
    // as one does that has only just joined.
    const track = { kind: 'video', sid: `V_${identity}`, attach(el) { if (lateMs) { el.dataset.camera = identity; setTimeout(() => { el.srcObject = stream; el.play?.().catch(() => {}); }, lateMs); return el; } el.srcObject = stream; el.dataset.camera = identity; el.play?.().catch(() => {}); return el; }, detach(el) { if (el) { el.srcObject = null; delete el.dataset.camera; } } };
    pubs.set(track.sid, { kind: 'video', source: 'camera', isMuted: false, track });
  }
  const audio = [];
  if (mic) {
    const stream = toneStream();
    const track = { kind: 'audio', sid: `A_${identity}`, attach() { const el = document.createElement('audio'); el.srcObject = stream; el.autoplay = true; el.dataset.sound = identity; return el; }, detach() {} };
    audio.push(track);
  }
  return { identity, videoTrackPublications: pubs, audio };
}

export class Room {
  constructor() { this.handlers = {}; this.remoteParticipants = new Map(); this.metadata = ''; this.canPlaybackAudio = true; this.open = false; W.rooms.push(this); }
  on(event, fn) { (this.handlers[event] = this.handlers[event] || []).push(fn); return this; }
  emit(event, ...args) { (this.handlers[event] || []).forEach((fn) => fn(...args)); }
  async connect() {
    if (W.down) throw new Error('no signal');
    this.open = true; this.metadata = W.metadata;
    for (const p of W.people) { this.remoteParticipants.set(p.identity, p); for (const t of p.audio) this.emit(RoomEvent.TrackSubscribed, t, null, p); }
  }
  async disconnect() { this.open = false; this.left = true; }
  async startAudio() {}
}
