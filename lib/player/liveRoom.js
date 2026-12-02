// lib/player/liveRoom.js — watching a show in its own room, in a browser.
//
// The website's side of lib/delivery.js. It meets the same contract as
// the YouTube and fixture sources (lib/player/PlayerSource.js), so the
// viewer's screen does not know or care which one it has.
//
// ── WHAT A VIEWER RECEIVES ────────────────────────────────────
// Korey, 2 Dec: "the viewer should only receive the final product, not
// all 3 cameras at once." So this plays one stream: the show as cut,
// graded and mixed upstream, from the show's audience room. If that
// stream is not there it plays the one camera on air from the show's
// own room, so the show is still watched (lib/player/feedRules.js says
// what, lib/player/feedSession.js does it, and both are shared with the
// app). This file is the browser part: the stage the picture is drawn
// on, the sound, and the words shown when there is no picture.
import { Room, RoomEvent } from 'livekit-client';
import { makeStateReporter } from './PlayerSource.js';
import { livePositionMs, viewerIdentity, createLiveLink } from './liveRoomRules.js';
import { createProgramStage } from './programStage.js';
import { createFeedSession } from './feedSession.js';

export function createLiveRoomSource(show) {
  let report = () => {};
  let onError = null;
  let host = null;
  // The stage holds whatever it is showing until the next picture has
  // a frame, so neither a cut nor a change of feed is a black frame
  // (./programStage.js).
  let stage = null;
  let notice = null;
  let soundButton = null;
  let session = null;               // the feed being watched (./feedSession.js)
  let link = null;
  let linkState = 'stopped';
  let hadPicture = false;
  const identity = viewerIdentity(show?.id);
  const sounds = new Map();         // track sid -> { el, track }
  // The frame starts every player silent and asks for sound a moment
  // later (components/viewer/PlayerFrame.jsx), so a preview that was
  // asked to stay quiet stays quiet.
  let soundOn = false;
  let firstTouch = null;

  const say = (text) => { if (notice) { notice.textContent = text || ''; notice.style.display = text ? 'flex' : 'none'; } };

  /** Put the picture on screen and the right sound on. Called whenever anything changes. */
  function draw() {
    if (!session || !stage) return;
    const v = session.view();
    stage.setFeeds(v.feeds);
    stage.setProgram({ layers: v.layers, transition: v.transition });
    // The sound of the feed being watched, and no other.
    const want = new Map(v.audio.map((a) => [a.track.sid, a.track]));
    for (const [sid, held] of sounds) if (!want.has(sid)) dropSound(held.track);
    for (const track of want.values()) addSound(track);
    if (v.picture || stage.showing() > 0) { hadPicture = true; if (linkState === 'live') say(''); report('playing'); }
    // The final product was on screen and has stopped arriving: the
    // player is already getting the show back another way. Before any
    // picture, or with the cameras' room and nobody in it, it is waiting.
    else if (linkState === 'live') say(v.mode === 'program' && hadPicture ? 'Reconnecting' : 'Waiting for the artist\u2019s picture');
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

  function addSound(track) {
    if (sounds.has(track.sid)) return;
    const el = track.attach();
    el.muted = !soundOn || blocked;
    el.style.display = 'none';
    host?.appendChild(el);
    sounds.set(track.sid, { el, track });
    if (soundOn) wantSound();
  }
  function dropSound(track) {
    const held = sounds.get(track.sid);
    if (!held) return;
    try { track.detach(held.el); held.el.remove(); } catch { /* already gone */ }
    sounds.delete(track.sid);
  }
  const dropAllSound = () => { for (const held of [...sounds.values()]) dropSound(held.track); };

  async function wantSound() {
    if (!soundOn) return;
    let ok = true;
    for (const { el } of sounds.values()) {
      el.muted = false;
      try { await el.play(); } catch { ok = false; }
      if (el.paused) ok = false;
    }
    const room = session?.room();
    try { await room?.startAudio?.(); } catch { ok = false; }
    if (room && room.canPlaybackAudio === false) ok = false;
    blocked = !ok;
    if (blocked) {
      // Keep everything running without sound rather than stopped, so
      // the touch only has to turn the sound on.
      for (const { el } of sounds.values()) { el.muted = true; el.play?.().catch(() => {}); }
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

  /** Where to watch, asked of the server: the final product if it is there, the cameras if not. */
  async function ask({ want = null, check = false } = {}) {
    const q = new URLSearchParams({ identity });
    if (want) q.set('want', want);
    if (check) q.set('check', '1');
    const res = await fetch(`/api/viewer/show/${encodeURIComponent(show.id)}/feed?${q}`);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.mode) throw new Error(body?.error || 'could not get in');
    return body;
  }

  async function connectOnce() {
    const mine = createFeedSession({
      show: () => show,
      ask,
      livekit: { Room, RoomEvent },
      // Nothing is kept arriving that is not on screen. What is on
      // screen is kept until the stage has gone to the next picture.
      held: () => stage?.onAir() || [],
      onChange: () => { if (session === mine) draw(); },
      // A browser changes its mind about sound (a touch, a tab coming back).
      onRoom: (room) => { room.on(RoomEvent.AudioPlaybackStatusChanged, () => { wantSound(); }); },
      // LiveKit puts a short drop right by itself. Say so while it does.
      onMove: (what) => {
        if (session !== mine) return;
        if (what === 'reconnecting') { report('buffering'); say('Reconnecting'); } else { say(''); wantSound(); draw(); }
      },
    });
    await mine.open();
    session = mine;
    wantSound();
    draw();
    return {
      // When LiveKit's own attempts run out, the link opens a new
      // connection (lib/player/liveRoomRules.js createLiveLink). The
      // stage keeps the last frame it had meanwhile.
      onClosed(fn) { mine.onClosed((reason) => { if (session === mine) { session = null; dropAllSound(); stage?.setFeeds([]); } fn(reason); }); },
      async close() { if (session === mine) { session = null; dropAllSound(); stage?.setFeeds([]); } await mine.close(); },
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
      stage = createProgramStage({
        fit: opts.fit === 'contain' ? 'contain' : 'cover',
        // The stage has gone to another picture: the one it left can be let go.
        onChange: () => { session?.stageChanged(); },
      }).mount(host);
      notice = document.createElement('div');
      notice.setAttribute('role', 'status');
      notice.style.cssText = 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:16px;text-align:center;color:#fdfffc;background:rgba(1,22,39,0.72);font-size:16px';
      soundButton = document.createElement('button');
      soundButton.type = 'button';
      soundButton.textContent = 'Tap for sound';
      soundButton.style.cssText = 'display:none;position:absolute;left:10px;bottom:10px;min-height:44px;padding:0 16px;border-radius:22px;border:0;background:rgba(1,22,39,0.82);color:#fdfffc;font-weight:700;font-size:14px;font-family:inherit;cursor:pointer';
      soundButton.addEventListener('click', () => { wantSound(); });
      notice.style.zIndex = '8'; soundButton.style.zIndex = '9';
      host.append(notice, soundButton);

      link = createLiveLink({
        connect: connectOnce,
        onState: (state) => {
          linkState = state;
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
    /** For the tests and for a fault report: what the stage is showing, and which feed it is from. */
    debug() { const d = stage?.debug() || null; return d ? { ...d, feed: session?.debug() || null } : null; },
    sample(i = 0) { return stage?.sample(i) || null; },
    destroy() {
      if (typeof window !== 'undefined' && this._online) window.removeEventListener('online', this._online);
      link?.stop();
      link = null;
      dropFirstTouch();
      try { stage?.destroy(); notice?.remove(); soundButton?.remove(); } catch { /* already gone */ }
      stage = null; notice = null; soundButton = null; host = null;
      void onError;
    },
  };
}
