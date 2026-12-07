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
// scanner reads the code out of it. Which job the camera gets is not
// asked: lib/cameraLink.js gives Close, then Side.
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../lib/viewerApi';
import { nextCameraRole, cameraTitle, spacedCode, CAMERAS_FULL_LINE } from '../../lib/cameraLink.js';

export const pairLink = (code, origin = (typeof window === 'undefined' ? '' : window.location.origin)) => `${origin}/cam/pair?code=${encodeURIComponent(code)}`;

/**
 * `sendingRoles` is the jobs of the added cameras that are sending now,
 * so a job is not given out twice. `context` is 'rehearsal' from Kit
 * Check and Settings, 'show' from a show that has started.
 */
export default function AddCamera({ accessToken, sendingRoles = [], context = 'rehearsal', showId = null, room = null, slot = null, onClose, testid = 'add-camera' }) {
  const role = nextCameraRole(sendingRoles);
  const [state, setState] = useState({ busy: true });

  const mint = useCallback(async () => {
    if (!role) { setState({ error: CAMERAS_FULL_LINE, full: true }); return; }
    if (!accessToken) return;
    setState({ busy: true });
    const body = context === 'show' ? { action: 'invite', role, slot, context: 'show', show_id: showId, room } : { action: 'invite', role, context: 'rehearsal' };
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
    setState({ code: p.code, expiresAt: p.expiresAt || null, qr });
  }, [accessToken, role, context, showId, room, slot]);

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
      {state.busy ? <span className="v-muted" role="status">Making a code</span> : null}
      {state.error ? (
        <div className="v-col" style={{ gap: 8 }}>
          <span role="alert" style={{ color: 'var(--orange)' }} data-testid={`${testid}-error`}>{state.error}</span>
          {state.full ? null : <button type="button" className="v-btn v-btn-ghost-dark" style={{ alignSelf: 'flex-start' }} onClick={mint}>Try again</button>}
        </div>
      ) : null}
      {state.code ? (
        <div className="v-row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {state.qr ? <img src={state.qr} alt="A code to scan with the phone that will be the camera" width={168} height={168} style={{ borderRadius: 8, background: '#fff' }} /> : null}
          <div className="v-col" style={{ gap: 10, flex: 1, minWidth: 220 }}>
            <span>This will be your <strong>{cameraTitle(role)}</strong>. On the phone, open Loudentify and choose <strong>Use this phone as a camera</strong>, then scan this or type the code.</span>
            <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: 3, fontVariantNumeric: 'tabular-nums' }} data-testid={`${testid}-code`} aria-label={`Code ${state.code.split('').join(' ')}`}>{spacedCode(state.code)}</span>
            <span className="v-muted" style={{ fontSize: 14 }}>The code works once and lasts ten minutes. The camera appears here when it connects.</span>
            <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <a className="v-btn v-btn-ghost-dark" href={pairLink(state.code)} target="_blank" rel="noreferrer" data-testid={`${testid}-this-computer`} style={{ height: 'auto', minHeight: 44, padding: '8px 16px', whiteSpace: 'normal', textAlign: 'center' }}>Use another camera on this computer</a>
              <button type="button" className="v-btn v-btn-ghost-dark" onClick={mint} data-testid={`${testid}-new-code`}>New code</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
