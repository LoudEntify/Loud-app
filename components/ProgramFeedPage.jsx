'use client';

// components/ProgramFeedPage.jsx — the show's final product, composed.
//
// Korey, 2 Dec: "the viewer should only receive the final product, not
// all 3 cameras at once. Viewer is viewing final product, so cuts should
// happen elsewhere while viewer receives final product."
//
// This page is "elsewhere". Nobody opens it. LiveKit's recorder loads it
// in a browser of its own, in the show's room, and what that browser
// shows and plays IS the final product: it is recorded, and it is sent
// on to the audience room as the one stream viewers receive
// (lib/pipeline/programFeed.js, lib/player/feedRules.js).
//
// It draws the programme the artist and the controller set
// (lib/program.js, read from the room's note): the camera on air, the
// look on each camera, and the transition between cameras, on the same
// stage the controller's preview uses (lib/player/programStage.js).
// Every camera is kept arriving here, on air or not, because this is
// the one place a cut has to be instant: the camera cut to is already
// playing, underneath. It plays the artists' sound and nothing else.
//
// Nothing is written on the picture: no words, no badges, no waiting
// message. Before the first camera has a frame it is the plain ink
// background. A recording with a status message baked into it is worse
// than one that starts dark.
//
// LiveKit navigates to `${customBaseUrl}?url=…&token=…&layout=…`
// (lib/pipeline/livekitEgress.js). `layout` is 'solo' or 'versus'.
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { Room, RoomEvent, Track } from 'livekit-client';
import { createProgramStage } from '../lib/player/programStage';
import { parseRoomState, stageFor, isPerformerIdentity, roleOfIdentity, rolesInRoom, slotOfIdentity } from '../lib/player/liveRoomRules';
import { soundOnAir } from '../lib/pipeline/groupShow';
import { lookFor } from '../lib/program';
import { initHealthLog, logHealthEvent } from '../lib/healthLog';

/** If no camera has a frame by now, start anyway: a stream that starts dark is a stream; one that never starts is not. */
const START_ANYWAY_MS = 10000;

// LiveKit's recorder waits to be told the page is ready. Which of the
// two signals a given version honours is not something this repo can
// check, so both are sent, as the pilot's page does (EgressPage.jsx).
function tellRecorder(word) {
  console.log(word); // eslint-disable-line no-console
  try { document.dispatchEvent(new CustomEvent(`LK_${word}`)); } catch { /* only ever runs in the recorder's browser */ }
}

export default function ProgramFeedPage() {
  const params = useSearchParams();
  const url = params.get('url');
  const token = params.get('token');
  const asked = params.get('layout');
  const layout = asked === 'versus' || asked === 'group' ? asked : 'solo';
  const hostRef = useRef(null);

  useEffect(() => {
    if (!url || !token || !hostRef.current) return undefined;
    let over = false;
    let started = false;
    const host = hostRef.current;
    const stage = createProgramStage({ fit: 'cover', onChange: () => { if (!over) note('program_feed_cut'); } }).mount(host);
    // For looking at what a recorder's page is doing (and for the
    // browser walk, scripts/screen-harness/liveroom/program-run.mjs).
    window.__programStage = stage;
    // Every camera at full quality all the time: adaptive stream would
    // pause or shrink the ones underneath, and a cut would open soft.
    const room = new Room({ adaptiveStream: false, dynacast: false });
    const sounds = new Map(); // track sid -> { el: <audio>, slot }
    let lastCut = '';

    const camerasIn = () => {
      const out = [];
      room.remoteParticipants.forEach((p) => {
        if (!roleOfIdentity(p.identity)) return;   // an artist's device or a camera on a stand, and nothing else
        p.videoTrackPublications.forEach((pub) => { if (pub.track && !pub.isMuted && pub.source === Track.Source.Camera) out.push({ identity: p.identity, track: pub.track }); });
      });
      return out;
    };

    function note(event) {
      const d = stage.debug();
      const on = (d?.layers || []).map((L) => L.shown).filter(Boolean).join(',');
      if (event === 'program_feed_cut') { if (on === lastCut) return; lastCut = on; }
      logHealthEvent(event, { onAir: on.slice(0, 160), cameras: d?.feeds?.length || 0, gl: Boolean(d?.gl), layout, w: window.innerWidth, h: window.innerHeight });
    }

    function draw() {
      if (over) return;
      const state = parseRoomState(room.metadata);
      const cameras = camerasIn();
      const layers = stageFor({
        cameras,
        mode: layout,
        view: state.versusView || 'conversation',
        cut: state.cut,
        slot: 'a',
        orientation: window.innerWidth > window.innerHeight ? 'landscape' : 'portrait',
      });
      // A group show: while one artist performs, only theirs is heard
      // (lib/pipeline/groupShow.js soundOnAir). Everybody again when they talk.
      sounds.forEach((s) => { s.el.muted = !soundOnAir({ mode: layout, view: state.versusView || 'conversation', slot: s.slot, sound: state.stageSound }); });
      stage.setFeeds(cameras);
      const roles = rolesInRoom(cameras);
      stage.setProgram({
        layers: layers.map((L) => ({ identity: L.camera.identity, role: L.role, rect: L.rect, look: lookFor(state, roles.get(L.camera.identity) || roleOfIdentity(L.camera.identity), state.look || null) })),
        transition: state.transition,
      });
    }

    function start(why) {
      if (started || over) return;
      started = true;
      tellRecorder('START_RECORDING');
      note(why);
    }
    // Ready when a camera is really on screen.
    let raf = 0;
    const watch = () => {
      if (started || over) return;
      const d = stage.debug();
      if (d?.layers?.some((L) => L.live)) { start('program_feed_ready'); return; }
      raf = requestAnimationFrame(watch);
    };
    const anyway = setTimeout(() => start('program_feed_started_dark'), START_ANYWAY_MS);

    function addSound(track, participant) {
      if (!isPerformerIdentity(participant?.identity) || sounds.has(track.sid)) return;
      const el = track.attach();
      el.style.display = 'none';
      host.appendChild(el);
      el.play?.().catch(() => {});
      sounds.set(track.sid, { el, slot: slotOfIdentity(participant.identity) });
    }
    function dropSound(track) {
      const s = sounds.get(track.sid);
      if (!s) return;
      try { track.detach(s.el); s.el.remove(); } catch { /* already gone */ }
      sounds.delete(track.sid);
    }

    room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => { if (track.kind === Track.Kind.Audio) addSound(track, participant); draw(); });
    room.on(RoomEvent.TrackUnsubscribed, (track) => { if (track.kind === Track.Kind.Audio) dropSound(track); draw(); });
    for (const e of [RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.RoomMetadataChanged, RoomEvent.Reconnected]) room.on(e, draw);
    // The show has ended, or the room has gone: the recording is finished.
    room.on(RoomEvent.Disconnected, () => { if (!over) tellRecorder('END_RECORDING'); });

    (async () => {
      try {
        await room.connect(url, token);
        if (over) return;
        initHealthLog({ showId: room.name, participantIdentity: room.localParticipant?.identity || 'egress', role: 'egress' });
        try { await room.startAudio(); } catch { /* the recorder's browser allows sound without a touch */ }
        draw();
        raf = requestAnimationFrame(watch);
      } catch (e) {
        // Nothing to compose. The recorder gives up on a page that never
        // says it is ready, which is the honest outcome.
        console.error('[programme] could not join the room', e); // eslint-disable-line no-console
      }
    })();

    return () => {
      over = true;
      clearTimeout(anyway);
      cancelAnimationFrame(raf);
      sounds.forEach((s) => s.el.remove());
      sounds.clear();
      stage.destroy();
      room.disconnect();
    };
  }, [url, token, layout]);

  if (!url || !token) {
    return <div style={{ padding: 24, color: '#fdfffc', background: '#011627', minHeight: '100vh' }}>This page is loaded by the show recorder. It has nothing to show on its own.</div>;
  }
  // Fixed over everything: whatever the site's own layout puts on a page is not part of the show.
  return <div ref={hostRef} data-testid="program-feed" style={{ position: 'fixed', inset: 0, zIndex: 2147483000, background: '#011627', overflow: 'hidden' }} />;
}
