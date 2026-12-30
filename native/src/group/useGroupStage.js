// native/src/group/useGroupStage.js — a group show's stage, on the phone.
//
// The phone's copy of lib/board/useGroupStage.js: who is in the show,
// who is on stage and whose sound is going out, from
// /api/artist/shows/:id/stage, asked again every few seconds, with the
// room's own note laid over it because the note arrives first.
// docs/GROUP_SHOW.md.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { readProgramNote } from '@loud/lib/program.js';
import { seatOnStage } from '@loud/lib/pipeline/groupShow.js';

const EVERY_MS = 4000;

/** What the room has been told, kept in step with the room. */
export function useRoomNote(room) {
  const [note, setNote] = useState(null);
  useEffect(() => {
    if (!room?.on) { setNote(null); return undefined; }
    const read = () => { if (room.metadata) setNote(readProgramNote(room.metadata)); };
    room.on('roomMetadataChanged', read);
    room.on('connectionStateChanged', read);
    read();
    return () => { room.off?.('roomMetadataChanged', read); room.off?.('connectionStateChanged', read); };
  }, [room]);
  return note;
}

export function useGroupStage({ showId, accessToken, enabled = true, room = null } = {}) {
  const [stage, setStage] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const note = useRoomNote(enabled ? room : null);

  const load = useCallback(async () => {
    if (!showId || !accessToken || !enabled) return;
    const r = await api(`/api/artist/shows/${showId}/stage`, { accessToken });
    if (!alive.current) return;
    if (r.ok) { setStage(r.data); setError(null); } else if (r.status === 403 || r.status === 404 || r.status === 409) setError(r.data?.error || 'This show could not be opened.');
  }, [showId, accessToken, enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const t = setInterval(load, EVERY_MS);
    return () => clearInterval(t);
  }, [load, enabled]);

  const send = useCallback(async (body) => {
    if (!showId || !accessToken) return { ok: false };
    setBusy(true);
    const r = await api(`/api/artist/shows/${showId}/stage`, { method: 'POST', accessToken, body });
    if (alive.current) { setBusy(false); if (r.ok) setStage((s) => ({ ...(s || {}), ...r.data })); }
    return r.ok ? { ok: true } : { ok: false, error: r.data?.error || 'That did not reach the show. Try again.' };
  }, [showId, accessToken]);

  const view = note?.versusView || stage?.view || 'conversation';
  const on = seatOnStage(view);
  const merged = stage ? {
    ...stage, view, onStage: on,
    sound: on ? (note?.versusView ? note.stageSound || 'performer' : stage.sound || 'performer') : 'everyone',
    seats: (stage.seats || []).map((s) => ({ ...s, onStage: s.slot === on })),
  } : null;

  return {
    stage: merged, error, busy, reload: load,
    perform: (seat) => send({ action: 'perform', seat }),
    talk: () => send({ action: 'talk' }),
    setSound: (sound) => send({ action: 'sound', sound }),
  };
}
