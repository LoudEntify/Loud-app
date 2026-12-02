// A pretend camera session: a room with this phone and whatever
// __phone.remotes lists, so the real rehearsal hook can be exercised.
const P = () => (globalThis.__phone || {});
const mkPub = (name, local = false) => ({ track: { name, mediaStreamTrack: { id: `mst-${name}`, remote: !local, _peerConnectionId: 1 } }, isMuted: false, trackSid: name });
const mkPart = (identity, local = false) => { const pub = mkPub(identity, local); return { identity, videoTrackPublications: new Map([[identity, pub]]), getTrackPublication: () => pub }; };
export class CameraSession {
  constructor(o) { Object.assign(this, o); this.shot = { zoom: 1, cx: 0.5, cy: 0.5 }; this.turned = Boolean(o.turned); (P().calls || []).push(['CameraSession', { fps: o.frameRate, facing: o.facing, flip: o.flip, zoom: o.zoom, turned: o.turned, room: o.room, orientation: o.orientation }]); }
  async start() {
    // The camera has a picture before it is in the room.
    this.track = { mediaStream: { toURL: () => 'camfeed-a-wide-me' } };
    this.onEvent?.('preview', { track: this.track });
    await new Promise((r) => setTimeout(r, P().camDelay ?? 150));
    const local = mkPart('camfeed-a-wide-me', true);
    const remotes = new Map((P().remotes || []).map((id) => [id, mkPart(id)]));
    const handlers = {};
    this.room = { name: 'rehearsal', localParticipant: local, remoteParticipants: remotes, on: (e, f) => { (handlers[e] = handlers[e] || []).push(f); }, off: () => {}, _emit: (e) => (handlers[e] || []).forEach((f) => f()) };
    globalThis.__room = this.room;
    this.publication = local.getTrackPublication();
    if (this.zoom > 1) await this.setZoom(this.zoom);
    this.onEvent?.('published', {});
  }
  // The back camera of the pretend phone holds 60 when __phone.fps60 is set; the front never does.
  frameRates() { const can = Boolean(P().fps60) && this.facing !== 'front'; const now = can && Number(this.frameRate) === 60 ? 60 : 30; return { choices: can ? [30, 60] : [30], floats: P().fps60 === 'floats', now }; }
  zoomLimits() { return P().noZoom ? { min: 1, max: 1, digital: false } : this.facing === 'front' ? { min: 1, max: 1.2, digital: true } : { min: 1, max: 3, digital: false }; }
  async setZoom(z) { const l = this.zoomLimits(); this.shot = { ...this.shot, zoom: Math.min(l.max, Math.max(1, z)) }; (P().calls || []).push(['setZoom', z]); return { ok: true, zoom: this.shot.zoom, clamped: this.shot.zoom !== z }; }
  async setTurned(t) { this.turned = Boolean(t); (P().calls || []).push(['setTurned', t]); }
  status() { return null; }
  async stop() { (P().calls || []).push(['stop']); await new Promise((r) => setTimeout(r, 50)); }
}
export const readProfile = async () => ({});
