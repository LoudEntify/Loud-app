// A pretend LiveKit for the browser checks (run.mjs, program-run.mjs,
// control-run.mjs). It has rooms, people, cameras and sound, and the
// test moves them about: a camera leaves, the network drops, a room's
// note changes. The pictures are real <video> streams (a coloured
// canvas per camera) and the sound is a real, very quiet tone, so the
// browser's own rules about playing sound apply exactly as they would
// to a show.
//
// Two ways of being in a room, as with the real thing:
//   joined plainly            everything in the room arrives (the
//                             controller, the page that composes the show)
//   joined { autoSubscribe: false }   nothing arrives until it is asked
//                             for, track by track, and what is asked for
//                             takes a moment (a viewer's player)
//
// Rooms are told apart by the token used to join, which the pretend
// server makes the room's name. A token that names no room gets the one
// unnamed room (`W.people`, `W.metadata`), as before there were two.
export const RoomEvent = {
  TrackSubscribed: 'trackSubscribed', TrackUnsubscribed: 'trackUnsubscribed', TrackPublished: 'trackPublished', TrackUnpublished: 'trackUnpublished', TrackMuted: 'trackMuted', TrackUnmuted: 'trackUnmuted',
  ParticipantConnected: 'participantConnected', ParticipantDisconnected: 'participantDisconnected', RoomMetadataChanged: 'roomMetadataChanged',
  AudioPlaybackStatusChanged: 'audioPlaybackStatusChanged', Reconnecting: 'reconnecting', Reconnected: 'reconnected', Disconnected: 'disconnected',
};
export const Track = { Source: { Camera: 'camera' }, Kind: { Audio: 'audio', Video: 'video' } };

const W = (globalThis.__world = globalThis.__world || { rooms: [], down: false, people: [], metadata: '' });
W.places = W.places || {};          // room name -> { people: [person], metadata }
W.subscribeMs = W.subscribeMs ?? 80; // how long a track asked for takes to arrive
W.mostVideo = 0;                     // the most pictures any one on-demand connection was being sent at once

const COLOUR = { main: '#2ec4b6', close: '#e71d36', side: '#6a4c93', b: '#ff9f1c' };
const colourOf = (identity) => (identity.includes('-b-') ? COLOUR.b : identity.includes('close') ? COLOUR.close : identity.includes('side') ? COLOUR.side : COLOUR.main);

/**
 * A camera's picture: a flat colour with a small square moving across
 * it. `program` makes it the show's final product instead: the colour
 * of whichever camera that room's note says is on air, as a composed
 * stream would be.
 */
function pictureFor(identity, program = null) {
  const c = document.createElement('canvas'); c.width = 90; c.height = 160;
  const g = c.getContext('2d');
  let n = 0;
  const paint = () => {
    let colour = colourOf(identity);
    if (program) {
      let cut = 'main';
      try { cut = JSON.parse(W.places[program]?.metadata || '{}').cut || 'main'; } catch { cut = 'main'; }
      colour = COLOUR[cut] || COLOUR.main;
    }
    g.fillStyle = colour; g.fillRect(0, 0, 90, 160); g.fillStyle = '#011627'; g.fillRect((n += 3) % 90, 70, 12, 12);
  };
  paint(); setInterval(paint, program ? 40 : 100);
  return c.captureStream(program ? 25 : 10);
}
let ctx = null;
function toneStream() {
  ctx = ctx || new AudioContext();
  const osc = ctx.createOscillator(); const gain = ctx.createGain(); gain.gain.value = 0.0005;
  const out = ctx.createMediaStreamDestination(); osc.connect(gain).connect(out); osc.start();
  return out.stream;
}

function videoTrack(identity, stream, lateMs, tag = '') {
  const copies = new Map(); // element -> its own copy of the stream, so letting go of it ends it for that element alone
  return {
    kind: 'video', sid: `V_${identity}${tag}`,
    attach(el) {
      el.dataset.camera = identity;
      const give = () => { const copy = stream.clone(); copies.set(el, copy); el.srcObject = copy; el.play?.().catch(() => {}); };
      // `lateMs`: a camera whose first frame takes that long to arrive,
      // as one does that has only just joined.
      if (lateMs) setTimeout(give, lateMs); else give();
      return el;
    },
    detach(el) { if (el) { copies.get(el)?.getTracks().forEach((t) => t.stop()); copies.delete(el); el.srcObject = null; delete el.dataset.camera; } },
    /** The track stops arriving. An element showing it keeps its last frame, as a browser does. */
    end() { for (const copy of copies.values()) copy.getTracks().forEach((t) => t.stop()); },
  };
}
function audioTrack(identity, stream, tag = '') {
  return { kind: 'audio', sid: `A_${identity}${tag}`, attach() { const el = document.createElement('audio'); el.srcObject = stream; el.autoplay = true; el.dataset.sound = identity; return el; }, detach() {} };
}

/** Someone in the show: `camera` and `mic` say what they send. */
export function person(identity, { camera = true, mic = false, lateMs = 0, program = null } = {}) {
  const pubs = new Map();
  const spec = { identity, lateMs, video: null, sound: null };
  if (camera) {
    spec.video = pictureFor(identity, program);
    const track = videoTrack(identity, spec.video, lateMs);
    pubs.set(track.sid, { kind: 'video', source: 'camera', isMuted: false, track });
  }
  const audio = [];
  if (mic) { spec.sound = toneStream(); audio.push(audioTrack(identity, spec.sound)); }
  return { identity, videoTrackPublications: pubs, trackPublications: pubs, audio, spec };
}

const placeOf = (name) => (W.places[name] = W.places[name] || { people: [], metadata: '' });
const roomsIn = (name) => W.rooms.filter((r) => r.open && r.place === name);

/** Someone joins a named room. Everyone in it is told. */
W.add = (name, identity, opts) => {
  const p = person(identity, opts);
  placeOf(name).people.push(p);
  for (const r of roomsIn(name)) r._arrive(p);
  return p;
};
/** Someone leaves a named room. */
W.remove = (name, identity) => {
  const place = placeOf(name);
  place.people = place.people.filter((p) => p.identity !== identity);
  for (const r of roomsIn(name)) r._depart(identity);
};
/** A named room's note changes. */
W.note = (name, note) => {
  const place = placeOf(name);
  place.metadata = typeof note === 'string' ? note : JSON.stringify(note);
  for (const r of roomsIn(name)) { r.metadata = place.metadata; r.emit(RoomEvent.RoomMetadataChanged); }
};
/** Whose pictures the on-demand connections to a named room are being sent right now. */
W.taking = (name, kind = 'video') => {
  const out = [];
  for (const r of roomsIn(name)) if (r.onDemand) r.remoteParticipants.forEach((p) => p.trackPublications.forEach((pub) => { if (pub.kind === kind && pub.track) out.push(p.identity); }));
  return out;
};
W.openIn = (name) => roomsIn(name).length;

export class Room {
  constructor() { this.handlers = {}; this.remoteParticipants = new Map(); this.metadata = ''; this.canPlaybackAudio = true; this.open = false; this.place = null; this.onDemand = false; this.n = 0; W.rooms.push(this); }
  on(event, fn) { (this.handlers[event] = this.handlers[event] || []).push(fn); return this; }
  emit(event, ...args) { (this.handlers[event] || []).forEach((fn) => fn(...args)); }
  async connect(_url, token, opts) {
    if (W.down) throw new Error('no signal');
    this.open = true;
    this.onDemand = opts?.autoSubscribe === false;
    const named = Object.prototype.hasOwnProperty.call(W.places, token);
    this.place = named ? token : null;
    this.name = named ? token : 'show-abc';
    const place = named ? W.places[token] : { people: W.people, metadata: W.metadata };
    this.metadata = place.metadata;
    for (const p of place.people) this._arrive(p, true);
  }
  /** This connection's own view of someone in the room. */
  _arrive(p, quiet = false) {
    if (!this.onDemand) {
      this.remoteParticipants.set(p.identity, p);
      if (!quiet) this.emit(RoomEvent.ParticipantConnected, p);
      for (const pub of p.videoTrackPublications.values()) if (!quiet) this.emit(RoomEvent.TrackSubscribed, pub.track, pub, p);
      for (const t of p.audio) this.emit(RoomEvent.TrackSubscribed, t, null, p);
      return;
    }
    const mine = { identity: p.identity, trackPublications: new Map(), videoTrackPublications: new Map() };
    const make = (kind, build) => {
      const pub = { kind, source: kind === 'video' ? 'camera' : 'microphone', isMuted: false, track: undefined, wanted: false };
      pub.setSubscribed = (want) => {
        pub.wanted = Boolean(want);
        if (!want) {
          const gone = pub.track; pub.track = undefined;
          if (gone) { gone.end?.(); this.emit(RoomEvent.TrackUnsubscribed, gone, pub, mine); }
          return;
        }
        setTimeout(() => {
          if (!pub.wanted || pub.track || !this.open || !this.remoteParticipants.has(p.identity)) return;
          pub.track = build(`_${(this.n += 1)}`);
          if (kind === 'video') W.mostVideo = Math.max(W.mostVideo, W.taking(this.place).length);
          this.emit(RoomEvent.TrackSubscribed, pub.track, pub, mine);
        }, W.subscribeMs);
      };
      mine.trackPublications.set(`${kind}_${p.identity}`, pub);
      if (kind === 'video') mine.videoTrackPublications.set(`${kind}_${p.identity}`, pub);
    };
    if (p.spec.video) make('video', (tag) => videoTrack(p.identity, p.spec.video, p.spec.lateMs, tag));
    if (p.spec.sound) make('audio', (tag) => audioTrack(p.identity, p.spec.sound, tag));
    this.remoteParticipants.set(p.identity, mine);
    if (!quiet) this.emit(RoomEvent.ParticipantConnected, mine);
  }
  _depart(identity) {
    const p = this.remoteParticipants.get(identity);
    if (!p) return;
    this.remoteParticipants.delete(identity);
    if (this.onDemand) p.trackPublications.forEach((pub) => { const gone = pub.track; pub.track = undefined; pub.wanted = false; if (gone) { gone.end?.(); this.emit(RoomEvent.TrackUnsubscribed, gone, pub, p); } });
    this.emit(RoomEvent.ParticipantDisconnected, p);
  }
  async disconnect() {
    const was = this.open;
    this.open = false; this.left = true;
    if (this.onDemand) this.remoteParticipants.forEach((p) => p.trackPublications.forEach((pub) => { pub.track?.end?.(); pub.track = undefined; pub.wanted = false; }));
    if (was) this.emit(RoomEvent.Disconnected, 'left');
  }
  async startAudio() {}
}
