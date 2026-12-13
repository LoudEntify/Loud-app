'use client';
// components/artist/AddCamera.jsx — add a camera to this rig, from the
// browser: a code to scan or type on the phone that will be the camera,
// and a way to use another camera plugged into this computer.
//
// Korey, 7 Dec: "Add Camera is showing the 404." The button on the web
// Kit Check was a link to /camera, a page that has never existed on the
// website (it is the phone app's route). The phone's Kit Check opens a
// sheet with a code (native/src/kit/AddCamera.js); this is that sheet for
// the browser, and the one place the website mints a camera code from
// Kit Check and Settings.
//
// The code is the one /api/camfeed/pair has always minted: single use,
// ten minutes. The picture to scan holds <site>/cam/pair?code=..., so a
// phone without the app opens it in its browser, and the app's own
// scanner reads the code out of it.
//
// Korey, 13 Dec: "Add camera is adding only close camera at every point
// in time. No wide, or other camera options." Which camera the phone
// becomes is now chosen here: Main, Close or Side, with the ones a
// connected camera already holds marked as in use. One is chosen as the
// panel opens (lib/cameraLink.js firstCameraChoice) so the code is still
// on screen at once; choosing another makes a code for that camera and
// withdraws the one nobody used.
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../lib/viewerApi';
import { cameraChoices, firstCameraChoice, cameraTitle, spacedCode, CAMERAS_FULL_LINE, MAIN_MOVES_LINE } from '../../lib/cameraLink.js';

export const pairLink = (code, origin = (typeof window === 'undefined' ? '' : window.location.origin)) => `${origin}/cam/pair?code=${encodeURIComponent(code)}`;

/**
 * `sendingRoles` is the jobs of the added cameras that are connected
 * now ('wide' for a phone that is the Main camera), so a job is not
 * given out twice. `context` is 'rehearsal' from Kit Check and Settings,
 * 'show' from a show that has started. `mainHere` is false on a
 * computer, where the first phone is offered as the Main camera.
 */
export default function AddCamera({ accessToken, sendingRoles = [], context = 'rehearsal', showId = null, room = null, slot = null, mainHere = false, onClose, testid = 'add-camera' }) {
  const choices = cameraChoices(sendingRoles);
  // Chosen once as the panel opens, then only by the person: a camera
  // connecting elsewhere must not change the job under a code on screen.
  const [role, setRole] = useState(() => firstCameraChoice(sendingRoles, { mainHere }));
  const [state, setState] = useState({ busy: true });
  const shown = useRef(null);   // the code on screen that nobody has used yet: { id, role }

  const mint = useCallback(async (job = role) => {
    // `job` is the camera this code is for, which may be one just chosen.
    if (!job) { setState({ error: CAMERAS_FULL_LINE, full: true }); return; }
    if (!accessToken) return;
    setState({ busy: true });
    // A code for another camera is still on screen: withdraw it, so it
    // is not left in the devices list as "waiting" for nobody. The
    // server already replaces an unused code for the SAME camera.
    const old = shown.current;
    shown.current = null;
    // `unused: true`: if a phone used that code a second ago it is a
    // camera now, and withdrawing the code must not pull the camera.
    if (old?.id && old.role !== job) api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'revoke', id: old.id, unused: true } }).catch(() => null);
    const body = context === 'show' ? { action: 'invite', role: job, slot, context: 'show', show_id: showId, room } : { action: 'invite', role: job, context: 'rehearsal' };
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body }).catch(() => null);
    const p = r?.data?.pairing || null;
    if (!r?.ok || !p?.code) {
      // The server's own words when they are meant for a person; a line
      // about its configuration is not, and is said plainly instead.
      const said = r?.data?.error;
      setState({ error: !said || /environment|LiveKit|variable/i.test(said) ? 'We could not make a code just now. Try again in a moment.' : said });
      return;
    }
    let qr = null;
    try { qr = await QRCode.toDataURL(pairLink(p.code), { margin: 1, width: 240 }); } catch { qr = null; }
    shown.current = { id: p.id || null, role: job };
    setState({ code: p.code, expiresAt: p.expiresAt || null, qr, role: job });
  }, [accessToken, role, context, showId, room, slot]);

  const choose = (next) => { if (next === role || state.busy) return; setRole(next); mint(next); };

  // A code is made as the panel opens, as on the phone: the artist came
  // here to add a camera, and a second press to ask for a code is one
  // press too many.
  // Once, even where React runs an opening effect twice (it does in
  // development): two requests at the same moment made two codes, and
  // the one not on screen was left in the list as "waiting".
  const opened = useRef(false);
  useEffect(() => { if (opened.current) return; opened.current = true; mint(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="v-card-dark v-col" role="region" aria-label="Add a camera" data-testid={testid} style={{ padding: 16, gap: 12 }}>
      <div className="v-row" style={{ justifyContent: 'space-between', gap: 12 }}>
        <h2 className="v-h2" style={{ fontSize: 20 }}>Add a camera</h2>
        {onClose ? <button type="button" className="v-btn v-btn-ghost-dark" onClick={onClose} data-testid={`${testid}-done`}>Done</button> : null}
      </div>
      {role ? (
        <div className="v-col" style={{ gap: 6 }}>
          <span className="v-board-label" id={`${testid}-which`}>WHICH CAMERA WILL IT BE</span>
          <div className="v-board-chips" role="group" aria-labelledby={`${testid}-which`} data-testid={`${testid}-choices`}>
            {choices.map((c) => (
              <button key={c.role} type="button" className="v-board-chip" aria-pressed={role === c.role} disabled={c.taken || Boolean(state.busy)} onClick={() => choose(c.role)}
                title={c.taken ? `You already have a ${c.title.toLowerCase()} connected` : c.note} data-testid={`${testid}-choice-${c.role}`}>
                {c.label}{c.taken ? ' · in use' : ''}
              </button>
            ))}
          </div>
          <span className="v-muted" style={{ fontSize: 14 }} data-testid={`${testid}-note`}>
            {choices.find((c) => c.role === role)?.note}{role === 'wide' ? ` ${MAIN_MOVES_LINE}` : ''}
          </span>
        </div>
      ) : null}
      {state.busy ? <span className="v-muted" role="status">Making a code</span> : null}
      {state.error ? (
        <div className="v-col" style={{ gap: 8 }}>
          <span role="alert" style={{ color: 'var(--orange)' }} data-testid={`${testid}-error`}>{state.error}</span>
          {state.full ? null : <button type="button" className="v-btn v-btn-ghost-dark" style={{ alignSelf: 'flex-start' }} onClick={() => mint()}>Try again</button>}
        </div>
      ) : null}
      {state.code ? (
        <div className="v-row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {state.qr ? <img src={state.qr} alt="A code to scan with the phone that will be the camera" width={168} height={168} style={{ borderRadius: 8, background: '#fff' }} /> : null}
          <div className="v-col" style={{ gap: 10, flex: 1, minWidth: 220 }}>
            <span>This will be your <strong data-testid={`${testid}-role`}>{cameraTitle(state.role || role)}</strong>. On the phone, open Loudentify and choose <strong>Use this phone as a camera</strong>, then scan this or type the code.</span>
            <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: 3, fontVariantNumeric: 'tabular-nums' }} data-testid={`${testid}-code`} aria-label={`Code ${state.code.split('').join(' ')}`}>{spacedCode(state.code)}</span>
            <span className="v-muted" style={{ fontSize: 14 }}>The code works once and lasts ten minutes. The camera appears here when it connects.</span>
            <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <a className="v-btn v-btn-ghost-dark" href={pairLink(state.code)} target="_blank" rel="noreferrer" data-testid={`${testid}-this-computer`} style={{ height: 'auto', minHeight: 44, padding: '8px 16px', whiteSpace: 'normal', textAlign: 'center' }}>Use another camera on this computer</a>
              <button type="button" className="v-btn v-btn-ghost-dark" onClick={() => mint()} data-testid={`${testid}-new-code`}>New code</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
