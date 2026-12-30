'use client';
// lib/board/useGroupStage.js — a group show's stage, for a screen.
//
// Who is in the show, who is on stage and whose sound is going out, from
// /api/artist/shows/:id/stage, asked again every few seconds. The room's
// note says the same thing sooner (the caller passes it in as `note`);
// this is what is true when the note has not arrived, and where the
// names come from.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../viewerApi';
import { seatOnStage } from '../pipeline/groupShow';

const EVERY_MS = 4000;

export function useGroupStage({ showId, accessToken, enabled = true, note = null } = {}) {
  const [stage, setStage] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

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

  // The room's note is the quicker of the two: lay it over what was last read.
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
