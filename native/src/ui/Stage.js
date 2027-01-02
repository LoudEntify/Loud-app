// What the viewers are seeing, on the artist's own screen.
//
// ── WHAT IT REPLACES ──────────────────────────────────────────
// The console drew the words "ON AIR · CLOSE" on an empty dark screen
// and put the artist's own camera in a 96x128 window in the corner,
// with this comment: "the console cannot show the composed frame itself
// (it is built server-side for the broadcast), so it names the camera
// on air rather than implying a preview it does not have."
//
// That was true of the COMPOSED frame and false of the picture. The
// artist's phone is in the room and its token carries canSubscribe, so
// every camera in the show is already on this device. Composing them
// the way the broadcast composes them is the same job the egress
// template does (components/EgressPage.jsx) and the same job a viewer's
// screen does — it does not need the server.
//
// So: solo fills the screen with whatever is on air, which is what a
// viewer sees. Versus splits, and the small window is the OTHER artist,
// which is the only thing a small window was ever for.
//
// ── AND IT IS THE DIAGNOSTIC ──────────────────────────────────
// A show that reaches YouTube as audio over a black frame has lost its
// video somewhere between the phone and the ingest. This view renders
// from the room itself, so it answers the question that narrows it: if
// the picture is here and not on YouTube, the fault is in the
// compositor; if it is missing here too, the fault is in the room.
import { useEffect, useReducer, useState } from 'react';
import { View } from 'react-native';
import { Text } from './Text';
import { color, space, face } from './tokens';
import { MediaTile } from './Surface';
import { roleOfIdentity, slotOfIdentity, rolesInRoom, stageFor } from '@loud/lib/player/liveRoomRules.js';

import { ProgramStage } from '../player/ProgramStage';
import { lookFor } from '@loud/lib/program.js';

// 'camfeed-{slot}-{role}-…' and 'contestant-{slot}-…', as the room
// names them. The one reading of them, shared with the viewer's screen
// and the website (lib/player/liveRoomRules.js). This file had its own
// copy, which called a phone paired as the wide camera 'wide' where
// everything else calls it 'main', so a cut to Main could miss it.
export { roleOfIdentity, slotOfIdentity };

/**
 * Every camera in the room, local and remote, as
 * { identity, slot, role, participant, publication }.
 *
 * Built from the room rather than from the server's idea of the rig:
 * the room is what the broadcast composes, so this is the same list the
 * compositor is working from, and a camera missing here is missing
 * there too.
 */
export function camerasInRoom(room) {
  if (!room) return [];
  const out = [];
  const add = (participant) => {
    const pubs = participant?.videoTrackPublications || participant?.videoTracks;
    if (!pubs?.forEach) return;
    pubs.forEach((pub) => {
      if (!pub?.track || pub.isMuted) return;
      // Screen share is how a b-roll clip is published; a clip is a
      // camera for cutting purposes and is labelled by its own role.
      const identity = participant.identity;
      out.push({ identity, slot: slotOfIdentity(identity), role: roleOfIdentity(identity), participant, publication: pub });
    });
  };
  add(room.localParticipant);
  const remotes = room.remoteParticipants || room.participants;
  if (remotes?.forEach) remotes.forEach(add);
  // Which cut each picture holds depends on who else is in the room: a
  // paired camera given Main is Main, and the artist's own device moves
  // to a cut nobody holds (lib/player/liveRoomRules.js rolesInRoom).
  const roles = rolesInRoom(out);
  for (const c of out) c.role = roles.get(c.identity) ?? c.role;
  return out;
}

/**
 * The camera a cut should show.
 *
 * Same fallback chain the egress template uses: the requested role
 * first, then the performer's own camera, then anything. A cut whose
 * camera has gone shows a picture rather than nothing, because a black
 * screen on a live show is indistinguishable from a broken one.
 */
export function cameraForCut(cameras, cut, slot = 'a') {
  const mine = cameras.filter((c) => !c.slot || c.slot === slot);
  const want = cut === 'main' ? 'main' : cut;
  return (
    mine.find((c) => c.role === want)
    || mine.find((c) => c.role === 'main')
    || mine[0]
    || cameras[0]
    || null
  );
}

/**
 * @param room      the LiveKit room this phone is in
 * @param cut       the cut on air ('main' | 'side' | 'close' | 'broll')
 * @param versus    true for a two-artist show
 * @param group     true for a group show (three to ten artists); `view` is who is on stage and
 *                  `orientation` the show's own shape, so the layout drawn is the one that goes out
 * @param slot      this artist's slot
 * @param program   what is on air (lib/program.js), for each camera's look and the transition
 * @param showLook  the show's own look, for a camera with none of its own
 */
export function Stage({ room, cut = 'main', versus = false, group = false, view = 'conversation', orientation = 'portrait', slot = 'a', program = null, showLook = null, showId = null, style }) {
  // The room is a mutable object, not state: a camera joining or
  // dropping changes nothing React can see. Without this the stage
  // shows whatever was in the room at the moment it first rendered,
  // which on a show that starts before the second phone is scanned is
  // one camera, forever.
  const [, bump] = useReducer((n) => n + 1, 0);
  const [box, setBox] = useState(null);
  useEffect(() => {
    if (!room?.on) return undefined;
    const EVENTS = [
      'trackSubscribed', 'trackUnsubscribed', 'trackPublished', 'trackUnpublished',
      'localTrackPublished', 'localTrackUnpublished',
      'trackMuted', 'trackUnmuted',
      'participantConnected', 'participantDisconnected',
      'connectionStateChanged',
    ];
    for (const e of EVENTS) room.on(e, bump);
    bump();
    return () => { for (const e of EVENTS) room.off?.(e, bump); };
  }, [room]);

  const cameras = camerasInRoom(room);
  const mine = cameraForCut(cameras, cut, slot);
  const lookOf = (identity) => lookFor(program, cameras.find((c) => c.identity === identity)?.role || roleOfIdentity(identity), showLook);
  const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
  const onLayout = (e) => { const { width, height } = e.nativeEvent.layout; setBox((b) => (b && b.w === width && b.h === height ? b : { w: width, h: height })); };

  // What a viewer sees, drawn the way a viewer's screen draws it
  // (../player/ProgramStage.js): every camera kept drawing, the one on
  // air on top, so the artist sees the same clean cut, the same look
  // and the same transition the audience does.
  const otherSlot = slot === 'a' ? 'b' : 'a';
  const theirs = versus ? (cameras.find((c) => c.slot === otherSlot) || null) : null;
  const layers = [];
  if (group) {
    // A group show (docs/GROUP_SHOW.md): the one layout rule the
    // finished show is composed by, from the cameras in this room.
    // A grid while they talk; the performer above a row of the others
    // while one performs. Every picture is fitted whole.
    for (const l of stageFor({ cameras, mode: 'group', view, orientation })) layers.push({ identity: l.camera.identity, role: l.role, rect: l.rect, look: lookOf(l.camera.identity) });
  } else if (!versus) {
    if (mine) layers.push({ identity: mine.identity, role: 'full', rect: WHOLE, look: lookOf(mine.identity) });
  } else {
    // Versus on the artist's own screen: you above, them below. The
    // small window is the other artist, which is the only thing a small
    // window was ever for.
    if (mine) layers.push({ identity: mine.identity, role: 'half', rect: { x: 0, y: 0, w: 1, h: 0.5 }, look: lookOf(mine.identity) });
    if (theirs) layers.push({ identity: theirs.identity, role: 'half', rect: { x: 0, y: 0.5, w: 1, h: 0.5 }, look: lookOf(theirs.identity) });
  }

  return (
    <View style={[{ flex: 1, backgroundColor: color.ink }, style]} onLayout={onLayout} testID="stage">
      {box && cameras.length ? (
        <ProgramStage
          cameras={cameras}
          layers={layers}
          transition={versus || group ? null : program?.transition || null}
          lookOf={lookOf}
          width={box.w}
          height={box.h}
          showId={showId}
        />
      ) : null}
      {(group ? !layers.length : !mine) ? <MediaTile label={group ? 'Waiting for the artists' : 'Waiting for a camera'} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: versus ? '50%' : 0 }} /> : null}
      {versus && !theirs ? <MediaTile label="Waiting for the other artist" style={{ position: 'absolute', left: 0, right: 0, top: '50%', bottom: 0 }} /> : null}
      {versus ? (
        <>
          <Text style={{ position: 'absolute', left: 8, top: '50%', marginTop: -24, fontFamily: face.bold, fontSize: 12, fontWeight: '700', color: color.porcelain }}>You</Text>
          <Text style={{ position: 'absolute', left: 8, bottom: 6, fontFamily: face.bold, fontSize: 12, fontWeight: '700', color: color.porcelain }}>Them</Text>
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: space.xs, marginTop: -space.xs / 2, backgroundColor: color.ink }} />
        </>
      ) : null}
    </View>
  );
}
