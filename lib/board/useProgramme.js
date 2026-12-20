'use client';
// lib/board/useProgramme.js — what is on air, as the board holds it.
//
// The programme is the server's (lib/program.js, shows.program). A screen
// shows a change at once and then takes the server's answer as the truth:
// if the server refuses or cannot be reached, the screen goes back to
// what it had and says so. Whatever the board hears (the console read,
// the heartbeat, the room) goes through `hear`, which keeps the newer of
// the two, so a late answer never undoes a later cut.
import { useCallback, useRef, useState } from 'react';
import { api } from '../viewerApi';
import { applyProgramChange, normaliseProgram, newerProgram } from '../program';

export function useProgramme({ showId, accessToken, by = 'controller', getAudio = null } = {}) {
  // The sound at the moment of a cut, when this device is the one performing (lib/audio/soundFacts.js).
  const getAudioRef = useRef(getAudio); getAudioRef.current = getAudio;
  const [program, setProgram] = useState(() => normaliseProgram(null));
  const [showLook, setShowLook] = useState(null);
  const [said, setSaid] = useState(null);
  const ref = useRef(program); ref.current = program;

  const say = useCallback((s) => { setSaid(s); if (s) setTimeout(() => setSaid((cur) => (cur === s ? null : cur)), 4000); }, []);
  const hear = useCallback((incoming) => { if (incoming) setProgram((cur) => newerProgram(cur, normaliseProgram(incoming))); }, []);

  /** Ask for a change: shown at once, then the server's answer is the truth. */
  // One change at a time, in the order they were pressed. The screen
  // shows each press at once; the requests go one after another, so an
  // answer to an earlier press can never arrive last and put the screen
  // back (found 13 Dec: a transition chosen, then Auto pressed at once).
  const queue = useRef(Promise.resolve());
  // `as` is who is making it when that is not this screen's person: a
  // cue from the track's sheet says 'cue', which leaves the show on Auto.
  const change = useCallback((what, as = by) => {
    const before = ref.current;
    const local = applyProgramChange(before, what, { by: as });
    if (local.refused) { say(local.refused); return Promise.resolve({ ok: false }); }
    if (local.changed) { ref.current = local.program; setProgram(local.program); }
    if (local.showLook) setShowLook(local.showLook);
    const send = async () => {
      const r = await api(`/api/artist/shows/${showId}/program`, { method: 'POST', accessToken, body: { ...what, by: as, audio: getAudioRef.current?.() || undefined } }).catch(() => ({ ok: false }));
      if (r.ok && r.data?.program) { const truth = normaliseProgram(r.data.program); ref.current = truth; setProgram(truth); if (r.data.look) setShowLook(r.data.look); return { ok: true }; }
      // Put back only what this press changed, if nothing has been pressed since.
      if (ref.current === local.program) { ref.current = before; setProgram(before); }
      say(r.data?.error || 'That did not reach the show. Try again.');
      return { ok: false };
    };
    const done = queue.current.then(send, send);
    queue.current = done.catch(() => {});
    return done;
  }, [accessToken, showId, by, say]);

  return { program, programRef: ref, showLook, setShowLook, hear, change, said, say };
}
