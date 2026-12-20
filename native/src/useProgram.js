// What is on air, as this phone knows it (lib/program.js).
//
// A screen hears about the programme three ways, and they do not arrive
// in order: its own tap (at once), the room's note (within a moment of
// anyone's change), and the heartbeat's answer (every few seconds, and
// the only one that works when this phone is not in the room). Each
// carries a count that goes up by one with every change, and the
// highest count is believed.
//
// `change` is how this screen asks for something: it shows the result
// straight away, asks the server, and takes the server's answer as the
// truth. If the server says no, the picture goes back to what it was
// and `refused` says why.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { report } from './report';
import { applyProgramChange, normaliseProgram, newerProgram, readProgramNote } from '@loud/lib/program.js';

export function useProgram({ showId, accessToken, room = null, initial = null, initialLook = null, getAudio = null }) {
  // The sound at the moment of a cut, when this phone is the one performing (lib/audio/soundFacts.js).
  const getAudioRef = useRef(getAudio); getAudioRef.current = getAudio;
  const [program, setProgram] = useState(() => normaliseProgram(initial));
  const [showLook, setShowLook] = useState(initialLook || null);
  const [refused, setRefused] = useState(null);
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  const programRef = useRef(program);
  programRef.current = program;

  const hear = useCallback((incoming) => {
    if (!incoming) return;
    setProgram((cur) => {
      const next = newerProgram(cur, normaliseProgram(incoming));
      return next.seq === cur.seq && next.cut === cur.cut && next.mode === cur.mode && JSON.stringify(next.looks) === JSON.stringify(cur.looks) && JSON.stringify(next.transition) === JSON.stringify(cur.transition) ? cur : next;
    });
  }, []);

  // From the console's first load.
  useEffect(() => { if (initial) hear(initial); }, [initial, hear]);
  useEffect(() => { if (initialLook) setShowLook(initialLook); }, [initialLook]);

  // From the room.
  useEffect(() => {
    if (!room?.on) return undefined;
    const read = () => {
      if (!room.metadata) return;
      const note = readProgramNote(room.metadata);
      hear(note);
      // The show's own look travels in the note too. Absent means none.
      if (note.seq > 0 || note.look) setShowLook(note.look || { lut: 'none', strength: 1 });
    };
    read();
    room.on('roomMetadataChanged', read);
    room.on('connectionStateChanged', read);
    return () => { room.off?.('roomMetadataChanged', read); room.off?.('connectionStateChanged', read); };
  }, [room, hear]);

  const change = useCallback(async (what, by = 'artist') => {
    const before = programRef.current;
    const local = applyProgramChange(before, what, { by });
    if (local.refused) { setRefused(local.refused); return { ok: false, refused: local.refused }; }
    setRefused(null);
    if (local.changed) { programRef.current = local.program; setProgram(local.program); }
    if (local.showLook) setShowLook(local.showLook);
    const started = Date.now();
    const r = await api(`/api/artist/shows/${showId}/program`, { method: 'POST', accessToken: tokenRef.current, body: { ...what, by, audio: getAudioRef.current?.() || undefined } }).catch(() => ({ ok: false, status: 0, data: null }));
    report('program_change', { what: Object.keys(what).join(','), take: what.take, mode: what.mode, look: what.look?.lut, camera: what.look?.camera, transition: what.transition?.type, by, ok: r.ok, status: r.status, ms: Date.now() - started, seq: r.data?.program?.seq, roomTold: r.data?.roomTold }, showId);
    if (r.ok && r.data?.program) {
      // The server's answer is the truth, whatever this phone guessed.
      const truth = normaliseProgram(r.data.program);
      programRef.current = truth; setProgram(truth);
      if (r.data.look) setShowLook(r.data.look);
      return { ok: true, program: truth };
    }
    // It did not take. Back to what it was, and say so.
    programRef.current = before; setProgram(before);
    const why = r.data?.error || (r.status === 0 ? 'No connection. That change did not reach the show.' : 'That change did not reach the show. Try again.');
    setRefused(why);
    return { ok: false, refused: why, status: r.status };
  }, [showId]);

  return { program, showLook, refused, clearRefused: () => setRefused(null), change, hear };
}

/**
 * The cameras that are sending in a room, by the camera they are:
 * { main: true, close: true }. Kept up to date as cameras come and go,
 * which the room itself does not tell React about.
 */
export function useRoomRoles(room, rolesIn) {
  const [roles, setRoles] = useState({});
  useEffect(() => {
    if (!room?.on) { setRoles({}); return undefined; }
    const read = () => {
      const next = rolesIn(room);
      setRoles((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    };
    const EVENTS = ['trackSubscribed', 'trackUnsubscribed', 'trackPublished', 'trackUnpublished', 'localTrackPublished', 'localTrackUnpublished', 'trackMuted', 'trackUnmuted', 'participantConnected', 'participantDisconnected', 'connectionStateChanged'];
    for (const e of EVENTS) room.on(e, read);
    read();
    return () => { for (const e of EVENTS) room.off?.(e, read); };
  }, [room, rolesIn]);
  return roles;
}
