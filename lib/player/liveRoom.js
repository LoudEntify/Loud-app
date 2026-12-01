// lib/player/liveRoom.js — watching a show in its own room, in a browser.
//
// The website's side of lib/delivery.js. It meets the same contract as
// the YouTube and fixture sources (lib/player/PlayerSource.js), so the
// viewer's screen does not know or care which one it has.
//
// The rules (which camera, when to reconnect, whose sound) are in
// lib/player/liveRoomRules.js and are shared with the app. This file is
// the browser part: a <video>, the artists' sound, and LiveKit.
import { Room, RoomEvent, Track } from 'livekit-client';
import { makeStateReporter } from './PlayerSource.js';
import {
  parseRoomState, stageFor, isPerformerIdentity, livePositionMs, viewerIdentity, createLiveLink,
} from './liveRoomRules.js';

export function createLiveRoomSource(show) {
  let report = () => {};
  let onError = null;
  let host = null;
  let videos = [];                  // two at most: a solo show uses one, Versus two
  let notice = null;
  let soundButton = null;
  let room = null;
  let link = null;
  let shown = [null, null];         // the track in each <video>
  const sounds = new Map();         // track sid -> <audio>
  // The frame starts every player silent and asks for sound a moment
  // later (components/viewer/PlayerFrame.jsx), so a preview that was
  // asked to stay quiet stays quiet.
  let soundOn = false;
  let firstTouch = null;

  const say = (text) => { if (notice) { notice.textContent = text || ''; notice.style.display = text ? 'flex' : 'none'; } };

  function camerasIn(r) {
    const out = [];
    r?.remoteParticipants?.forEach((p) => p.videoTrackPublications?.forEach((pub) => {
      if (pub.track && !pub.isMuted && pub.source === Track.Source.Camera) out.push({ identity: p.identity, track: pub.track });
    }));
    return out;
  }

  /** Put the on-air picture on screen. Called whenever anything in the room changes. */
  function draw() {
    if (!room || !videos.length) return;
    const state = parseRoomState(room.metadata);
    const stage = stageFor({
      cameras: camerasIn(room),
      mode: show?.performance_mode === 'versus' ? 'versus' : 'solo',
      view: state.versusView || show?.versus_view || 'conversation',
      cut: state.cut,
      slot: show?.active_performer_slot || 'a',
      orientation: show?.orientation,
    });
    videos.forEach((el, i) => {
      const layer = stage[i] || null;
      const next = layer?.camera?.track || null;
      if (layer) {
        const r = layer.rect;
        el.style.left = `${r.x * 100}%`; el.style.top = `${r.y * 100}%`;
        el.style.width = `${r.w * 100}%`; el.style.height = `${r.h * 100}%`;
        el.style.zIndex = layer.role === 'corner' ? '1' : '0';
        el.style.borderRadius = layer.role === 'corner' ? '10px' : '0';
      }
      el.style.display = layer ? 'block' : 'none';
      if (next === shown[i]) return;
      try { shown[i]?.detach?.(el); } catch { /* already gone */ }
      shown[i] = next;
      if (next) next.attach(el);
    });
    if (stage.length) { say(''); report('playing'); }
    else say('Waiting for the artist\u2019s picture');
  }

  // ── SOUND ───────────────────────────────────────────────────
  // A browser decides whether a page may make sound, and mostly it
  // says no until the person has touched the page. It does not always
  // say so: an element that started silent and is then given its sound
  // without a touch is simply paused. So this does not trust a flag. It
  // tries, looks at whether each one is really playing with its sound
  // on, and if any is not, keeps the show running silently and offers
  // "Tap for sound". Any touch anywhere then turns it on.
  let blocked = false;

  function addSound(track, participant) {
    if (!isPerformerIdentity(participant?.identity) || sounds.has(track.sid)) return;
    const el = track.attach();
    el.muted = !soundOn || blocked;
    el.style.display = 'none';
    host?.appendChild(el);
    sounds.set(track.sid, el);
    if (soundOn) wantSound();
  }
  function dropSound(track) {
    const el = sounds.get(track.sid);
    if (!el) return;
    try { track.detach(el); el.remove(); } catch { /* already gone */ }
    sounds.delete(track.sid);
  }

  async function wantSound() {
    if (!soundOn) return;
    let ok = true;
    for (const el of sounds.values()) {
      el.muted = false;
      try { await el.play(); } catch { ok = false; }
      if (el.paused) ok = false;
    }
    try { await room?.startAudio?.(); } catch { ok = false; }
    if (room && room.canPlaybackAudio === false) ok = false;
    blocked = !ok;
    if (blocked) {
      // Keep everything running without sound rather than stopped, so
      // the touch only has to turn the sound on.
      for (const el of sounds.values()) { el.muted = true; el.play?.().catch(() => {}); }
    }
    if (soundButton) soundButton.style.display = blocked ? 'block' : 'none';
    if (blocked && !firstTouch && typeof window !== 'undefined') {
      firstTouch = () => { wantSound(); };
      window.addEventListener('pointerdown', firstTouch, { passive: true });
      window.addEventListener('keydown', firstTouch);
    }
    if (!blocked) dropFirstTouch();
  }
  function dropFirstTouch() {
    if (!firstTouch || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', firstTouch);
    window.removeEventListener('keydown', firstTouch);
    firstTouch = null;
  }

  async function connectOnce() {
    const res = await fetch(`/api/token?room=${encodeURIComponent(show.room_name)}&identity=${encodeURIComponent(viewerIdentity(show.id))}`);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.token) throw new Error(body?.error || 'could not get in');

    const r = new Room({ adaptiveStream: true });
    r.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => { if (track.kind === Track.Kind.Audio) addSound(track, participant); draw(); });
    r.on(RoomEvent.TrackUnsubscribed, (track) => { if (track.kind === Track.Kind.Audio) dropSound(track); draw(); });
    r.on(RoomEvent.TrackMuted, draw);
    r.on(RoomEvent.TrackUnmuted, draw);
    r.on(RoomEvent.ParticipantDisconnected, draw);
    r.on(RoomEvent.RoomMetadataChanged, draw);
    r.on(RoomEvent.AudioPlaybackStatusChanged, () => { wantSound(); });
    // LiveKit puts a short drop right by itself. Say so while it does.
    r.on(RoomEvent.Reconnecting, () => { report('buffering'); say('Reconnecting'); });
    r.on(RoomEvent.Reconnected, () => { say(''); report('playing'); draw(); });

    await r.connect(body.url, body.token);
    room = r;
    wantSound();
    draw();
    return {
      // When LiveKit's own attempts run out, the link opens a new
      // connection (lib/player/liveRoomRules.js createLiveLink).
      onClosed(fn) { r.on(RoomEvent.Disconnected, (reason) => { if (room === r) room = null; shown = [null, null]; fn(reason); }); },
      async close() { if (room === r) room = null; sounds.forEach((el) => el.remove()); sounds.clear(); shown = [null, null]; await r.disconnect(); },
    };
  }

  return {
    kind: 'loudentify-live',
    // This source puts its own connection back (createLiveLink). The
    // frame's watchdog is for players that cannot, and must leave it be.
    keepsItself: true,
    mount(el, opts = {}) {
      report = makeStateReporter(opts);
      onError = opts.onError || null;
      host = el;
      host.style.position = host.style.position || 'relative';
      host.style.background = '#011627';
      videos = [0, 1].map(() => {
        const v = document.createElement('video');
        v.autoplay = true; v.playsInline = true; v.muted = true;   // the picture; sound is separate
        v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:none;object-fit:cover;background:#011627';
        return v;
      });
      notice = document.createElement('div');
      notice.setAttribute('role', 'status');
      notice.style.cssText = 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:16px;text-align:center;color:#fdfffc;background:rgba(1,22,39,0.72);font-size:16px';
      soundButton = document.createElement('button');
      soundButton.type = 'button';
      soundButton.textContent = 'Tap for sound';
      soundButton.style.cssText = 'display:none;position:absolute;left:10px;bottom:10px;min-height:44px;padding:0 16px;border-radius:22px;border:0;background:rgba(1,22,39,0.82);color:#fdfffc;font-weight:700;font-size:14px;font-family:inherit;cursor:pointer';
      soundButton.addEventListener('click', () => { wantSound(); });
      notice.style.zIndex = '2'; soundButton.style.zIndex = '3';
      host.append(...videos, notice, soundButton);

      link = createLiveLink({
        connect: connectOnce,
        onState: (state) => {
          if (state === 'connecting') { report('loading'); say('Connecting to the show'); }
          if (state === 'reconnecting') { report('buffering'); say('Reconnecting'); }
          if (state === 'live') { report('ready'); draw(); }
        },
      });
      if (opts.autoplay !== false) link.start();
      // Back on the network: do not wait out the timer.
      this._online = () => link?.retryNow();
      if (typeof window !== 'undefined') window.addEventListener('online', this._online);
      return this;
    },
    play() { link?.start(); },
    pause() { /* a live show is not paused; leaving the page stops it */ },
    seekToLive() { link?.retryNow(); },
    unmute() { soundOn = true; wantSound(); },
    muted() { return !soundOn; },
    positionMs() { return livePositionMs(show); },
    setVersusView() { draw(); },
    destroy() {
      if (typeof window !== 'undefined' && this._online) window.removeEventListener('online', this._online);
      link?.stop();
      link = null;
      dropFirstTouch();
      try { videos.forEach((v) => v.remove()); notice?.remove(); soundButton?.remove(); } catch { /* already gone */ }
      videos = []; notice = null; soundButton = null; host = null;
      void onError;
    },
  };
}
