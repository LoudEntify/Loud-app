'use client';
// components/artist/ControlScreen.jsx — the controller, on a laptop or in
// a phone's browser.
//
// Korey, 2 Dec, point 3: "Manual controls does not work on mobile or
// desktop. It should work for both with desktop having the advanced
// look. Controller (whether desktop/laptop or mobile) should have the
// viewers window, then active video list of camera feeds and effect view
// window of selected camera all on the same page to allow controller see
// what look is like before they publish any time during their control."
// Point 11: "Desktop controller should be able to add camera and it
// should be usable for the show."
//
// One page:
//   VIEWERS SEE  what is on air, drawn by the stage a viewer's page uses
//   PREVIEW      the camera picked, wearing the look being tried. Nothing
//                in it is on air until Take or Use this look.
//   CAMERAS      every camera that is sending, live. Click to preview,
//                double-click (or press its number) to take it.
//   LOOK, TRANSITION, TAKE
//   ADD A CAMERA a code and a link for a phone, or this computer's own
//                camera.
//
// This screen sends no picture and no sound. It joins the show's room to
// watch, the way a viewer does, and changes what is on air through the
// programme (POST /api/artist/shows/:id/program), which is the same door
// the phone uses. So a laptop open beside a performing phone is a second
// pair of hands and never a second performer.
//
// "The advanced look" on a wide screen: the three windows side by side,
// a strength slider rather than three steps, a transition length, and
// the keyboard (1 2 3 pick a camera, Enter takes it, A is Auto).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Room, RoomEvent, Track } from 'livekit-client';
import QRCode from 'qrcode';
import { useSession } from '../../lib/useSession';
import { api } from '../../lib/viewerApi';
import { createProgramStage } from '../../lib/player/programStage';
import { roleOfIdentity, slotOfIdentity, onAirCamera } from '../../lib/player/liveRoomRules';
import { applyProgramChange, normaliseProgram, newerProgram, readProgramNote, lookFor, lookIsOn, MAX_TRANSITION_MS } from '../../lib/program';
import { LOOK_CHOICES, TRANSITION_CHOICES } from '../../lib/direction';
import { TRANSITIONS } from '../../lib/pipeline/transitions';
import { CUTS } from '../../lib/liveCuts';
import { nextCameraRole } from '../../lib/cameraLink';
import { Skeleton, ErrorState } from '../viewer/States';
import PerformBar from './board/PerformBar';

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const labelOf = (role) => CUTS.find((c) => c.role === role)?.label || role || 'Camera';
const pairLink = (code) => (typeof window === 'undefined' ? '' : `${window.location.origin}/cam/pair?code=${encodeURIComponent(code)}`);

/** A stage (lib/player/programStage.js) in a box, kept in step with what it should show. */
function StageBox({ cameras, layers, transition, testid, border }) {
  const host = useRef(null);
  const stage = useRef(null);
  useEffect(() => {
    stage.current = createProgramStage({ fit: 'cover' }).mount(host.current);
    return () => { stage.current?.destroy(); stage.current = null; };
  }, []);
  useEffect(() => {
    stage.current?.setFeeds(cameras);
    stage.current?.setProgram({ layers, transition });
  });
  return <div ref={host} data-testid={testid} data-showing={layers[0]?.identity || ''} data-look={layers[0]?.look?.lut || 'none'} style={{ position: 'relative', width: '100%', aspectRatio: '9 / 16', borderRadius: 12, overflow: 'hidden', background: '#011627', border: `2px solid ${border}` }} />;
}

/** One camera in the list: its own <video>, attached once. */
function FeedTile({ camera, air, picked, number, onPick, onTake }) {
  const video = useRef(null);
  useEffect(() => {
    const el = video.current; const track = camera.track;
    if (!el || !track) return undefined;
    try { track.attach(el); el.play?.().catch(() => {}); } catch { /* a track that has gone */ }
    return () => { try { track.detach(el); } catch { /* gone */ } };
  }, [camera.track]);
  const role = roleOfIdentity(camera.identity);
  return (
    <button
      type="button"
      onClick={onPick}
      onDoubleClick={onTake}
      aria-label={`${labelOf(role)} camera${air ? ', on air' : ''}${picked ? ', in the preview' : ''}. Double-click to take.`}
      aria-pressed={picked}
      data-testid={`feed-${role}`}
      style={{ width: 120, flex: '0 0 auto', display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'stretch', color: 'var(--porcelain)', background: 'transparent', padding: 0 }}
    >
      <span style={{ position: 'relative', display: 'block', width: 120, aspectRatio: '9 / 16', borderRadius: 10, overflow: 'hidden', background: '#011627', border: `3px solid ${air ? 'var(--red)' : picked ? 'var(--teal)' : 'rgba(253,255,252,0.25)'}` }}>
        <video ref={video} muted playsInline autoPlay style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
        {air ? <span style={{ position: 'absolute', left: 4, top: 4, padding: '2px 6px', borderRadius: 6, background: 'var(--red)', color: '#fff', fontSize: 10, fontWeight: 700 }}>ON AIR</span> : null}
        {number ? <span style={{ position: 'absolute', right: 4, top: 4, minWidth: 18, padding: '2px 5px', borderRadius: 6, background: 'rgba(1,22,39,0.8)', fontSize: 11, fontWeight: 700 }}>{number}</span> : null}
      </span>
      <span style={{ fontSize: 14, fontWeight: 700, textAlign: 'center' }}>{labelOf(role)}</span>
    </button>
  );
}

const chip = (on, disabled = false) => ({ minHeight: 44, padding: '0 14px', borderRadius: 22, fontSize: 15, fontWeight: on ? 700 : 400, color: on ? 'var(--ink)' : 'var(--porcelain)', background: on ? 'var(--teal)' : 'rgba(253,255,252,0.12)', opacity: disabled ? 0.45 : 1, flex: '0 0 auto' });
const heading = { fontSize: 12, fontWeight: 700, letterSpacing: 1.1, color: 'rgba(253,255,252,0.75)' };

export default function ControlScreen({ showId }) {
  const router = useRouter();
  const { session, loading, accessToken } = useSession();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [program, setProgram] = useState(() => normaliseProgram(null));
  const [showLook, setShowLook] = useState(null);
  const [cameras, setCameras] = useState([]);       // [{ identity, track }]
  const [linkState, setLinkState] = useState('connecting');
  const [picked, setPicked] = useState(null);
  const [draft, setDraft] = useState(null);
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(null);
  const [adding, setAdding] = useState(null);       // { code, role, expiresAt, qr } | { error }
  const [wide, setWide] = useState(false);
  const programRef = useRef(program);
  programRef.current = program;
  const show = data?.show; const slot = data?.slot || 'a';

  useEffect(() => { if (!loading && !session) router.replace('/signup?trigger=perform'); }, [loading, session, router]);
  useEffect(() => {
    const read = () => setWide(window.innerWidth >= 900);
    read(); window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);

  const hear = useCallback((incoming) => { if (incoming) setProgram((cur) => newerProgram(cur, normaliseProgram(incoming))); }, []);

  // The show.
  const load = useCallback(async () => {
    if (!accessToken) return;
    const r = await api(`/api/artist/shows/${showId}/console`, { accessToken });
    if (!r.ok) { setErr(r.data?.error || 'Could not open the controller.'); return; }
    setData(r.data); hear(r.data.program); setShowLook((l) => l ?? r.data.show?.look ?? null);
  }, [accessToken, showId, hear]);
  useEffect(() => { load(); }, [load]);

  // The heartbeat: it keeps delivery checked and is the way this screen
  // hears the programme when the room has not said anything yet. It
  // carries no camera (v: 2).
  useEffect(() => {
    if (!accessToken || !show?.id) return undefined;
    let stop = false;
    const beat = async () => {
      const r = await api(`/api/artist/shows/${showId}/tick`, { method: 'POST', accessToken, body: { v: 2, healthy: { a: true, b: true } } });
      if (!stop && r.ok) hear(r.data?.program);
    };
    const t = setInterval(beat, 5000);
    return () => { stop = true; clearInterval(t); };
  }, [accessToken, show?.id, showId, hear]);

  // The room, joined to watch.
  const roomName = show?.room_name;
  useEffect(() => {
    if (!roomName) return undefined;
    let alive = true; let room = null; let timer = null; let attempt = 0;
    const readCameras = () => {
      if (!alive || !room) return;
      const out = [];
      room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => {
        if (pub.track && !pub.isMuted && pub.source === Track.Source.Camera && (slotOfIdentity(p.identity) || 'a') === slot) out.push({ identity: p.identity, track: pub.track });
      }));
      setCameras((cur) => (cur.length === out.length && cur.every((c, i) => c.identity === out[i].identity && c.track === out[i].track) ? cur : out));
    };
    const readNote = () => {
      if (!alive || !room?.metadata) return;
      const note = readProgramNote(room.metadata);
      hear(note);
      if (note.seq > 0 || note.look) setShowLook(note.look || { lut: 'none', strength: 1 });
    };
    let connect = null;
    // Try again after a wait that grows to eight seconds and never gives up.
    const again = () => { clearTimeout(timer); timer = setTimeout(() => connect?.(), Math.min(8000, 500 * 2 ** Math.min(attempt++, 4))); };
    connect = async () => {
      try {
        const res = await fetch(`/api/token?room=${encodeURIComponent(roomName)}&identity=${encodeURIComponent(`controller-${slot}-${Math.random().toString(36).slice(2, 10)}`)}`);
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.token) throw new Error('no token');
        const r = new Room({ adaptiveStream: false });
        for (const e of [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected]) r.on(e, readCameras);
        r.on(RoomEvent.RoomMetadataChanged, readNote);
        r.on(RoomEvent.Reconnecting, () => alive && setLinkState('reconnecting'));
        r.on(RoomEvent.Reconnected, () => { if (alive) { setLinkState('live'); readCameras(); readNote(); } });
        r.on(RoomEvent.Disconnected, () => { if (!alive || room !== r) return; room = null; setLinkState('reconnecting'); setCameras([]); again(); });
        await r.connect(body.url, body.token);
        if (!alive) { r.disconnect(); return; }
        room = r; attempt = 0; setLinkState('live'); readCameras(); readNote();
      } catch { if (alive) { setLinkState('reconnecting'); again(); } }
    };
    connect();
    return () => { alive = false; clearTimeout(timer); const r = room; room = null; r?.disconnect(); };
  }, [roomName, slot, hear]);

  // ── what is on air, and what is in the preview ──────────────
  const onAirCam = onAirCamera(cameras, { cut: program.cut, slot });
  const onAirRole = onAirCam ? roleOfIdentity(onAirCam.identity) : null;
  const pickedCam = cameras.find((c) => c.identity === picked) || null;
  const previewCam = pickedCam || onAirCam;
  const previewRole = previewCam ? roleOfIdentity(previewCam.identity) : null;
  const published = previewRole ? lookFor(program, previewRole, showLook) : { lut: 'none', strength: 1 };
  const trying = draft || published;
  const changedLook = Boolean(draft) && (draft.lut !== published.lut || draft.strength !== published.strength);
  const previewIsOnAir = Boolean(previewCam && onAirCam && previewCam.identity === onAirCam.identity);
  useEffect(() => { setDraft(null); }, [previewCam?.identity]);
  const lookOf = useCallback((identity) => lookFor(program, roleOfIdentity(identity), showLook), [program, showLook]);

  const say = (s) => { setSaid(s); if (s) setTimeout(() => setSaid((cur) => (cur === s ? null : cur)), 4000); };

  /** Ask for a change: shown at once, then the server's answer is the truth. */
  const change = useCallback(async (what) => {
    const before = programRef.current;
    const local = applyProgramChange(before, what, { by: 'controller' });
    if (local.refused) { say(local.refused); return { ok: false }; }
    if (local.changed) { programRef.current = local.program; setProgram(local.program); }
    if (local.showLook) setShowLook(local.showLook);
    const r = await api(`/api/artist/shows/${showId}/program`, { method: 'POST', accessToken, body: { ...what, by: 'controller' } });
    if (r.ok && r.data?.program) { const truth = normaliseProgram(r.data.program); programRef.current = truth; setProgram(truth); if (r.data.look) setShowLook(r.data.look); return { ok: true }; }
    programRef.current = before; setProgram(before);
    say(r.data?.error || 'That did not reach the show. Try again.');
    return { ok: false };
  }, [accessToken, showId]);

  const take = useCallback(async (cam = previewCam, withDraft = true) => {
    const role = cam ? roleOfIdentity(cam.identity) : null;
    if (!role || busy) return;
    setBusy('take');
    const what = { take: role };
    if (withDraft && changedLook && cam.identity === previewCam?.identity) what.look = { camera: role, ...trying };
    const r = await change(what);
    setBusy(null);
    if (r.ok) setDraft(null);
  }, [previewCam, busy, changedLook, trying, change]);
  const useLook = async () => {
    if (!previewRole || !changedLook || busy) return;
    setBusy('look');
    const r = await change({ look: { camera: previewRole, ...trying } });
    setBusy(null);
    if (r.ok) setDraft(null);
  };

  // The keyboard, on a screen wide enough to have one.
  const keys = useRef({});
  keys.current = { cameras, take, change, program };
  useEffect(() => {
    const down = (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = keys.current;
      const n = Number(e.key);
      if (n >= 1 && n <= k.cameras.length) { setPicked(k.cameras[n - 1].identity); e.preventDefault(); }
      else if (e.key === 'Enter') { k.take(); e.preventDefault(); }
      else if (e.key === 'a' || e.key === 'A') { k.change({ mode: k.program.mode === 'manual' ? 'auto' : 'manual' }); e.preventDefault(); }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  // ── add a camera ────────────────────────────────────────────
  const sendingRoles = useMemo(() => cameras.map((c) => roleOfIdentity(c.identity)).filter((r) => r && r !== 'main'), [cameras]);
  async function addCamera() {
    const role = nextCameraRole(sendingRoles);
    if (!role) { setAdding({ error: 'This show already has a close and a side camera. Stop one of them being a camera to add another.' }); return; }
    setAdding({ busy: true });
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'invite', role, slot, context: 'show', show_id: showId, room: show?.room_name } });
    const p = r.data?.pairing;
    if (!r.ok || !p?.code) { setAdding({ error: r.data?.error || 'We could not make a code. Try again.' }); return; }
    let qr = null;
    try { qr = await QRCode.toDataURL(pairLink(p.code), { margin: 1, width: 220 }); } catch { qr = null; }
    setAdding({ code: p.code, role, expiresAt: p.expiresAt, qr });
  }

  if (loading || (!data && !err)) return <div style={{ padding: 16 }}><Skeleton h={48} /><div style={{ height: 12 }} /><Skeleton h={420} /></div>;
  if (err) return <div style={{ padding: 16 }}><ErrorState title="Could not open the controller" body={err} onRetry={load} /></div>;

  const live = Boolean(show.actual_started_at && !show.actual_ended_at);
  const stageCams = cameras;
  const programWindow = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={heading}>VIEWERS SEE</div>
      <StageBox testid="control-program" cameras={stageCams} border="var(--red)" transition={program.transition}
        layers={onAirCam ? [{ identity: onAirCam.identity, role: 'full', rect: WHOLE, look: lookOf(onAirCam.identity) }] : []} />
      <div style={{ fontSize: 13, fontWeight: 700 }} data-testid="control-on-air">{onAirRole ? `ON AIR · ${labelOf(onAirRole).toUpperCase()}` : 'NOTHING ON AIR'}</div>
    </section>
  );
  const previewWindow = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={heading}>PREVIEW</div>
      <StageBox testid="control-preview" cameras={stageCams} border={changedLook || !previewIsOnAir ? 'var(--teal)' : 'rgba(253,255,252,0.3)'} transition={null}
        layers={previewCam ? [{ identity: previewCam.identity, role: 'full', rect: WHOLE, look: trying }] : []} />
      <div style={{ fontSize: 13 }} className="v-ellipsis" data-testid="control-preview-line">
        {previewRole ? `${labelOf(previewRole)}${lookIsOn(trying) ? ` · ${LOOK_CHOICES.find((l) => l.key === trying.lut)?.label || trying.lut}` : ''}${changedLook ? ' · not on air yet' : ''}` : 'Pick a camera'}
      </div>
    </section>
  );
  const takeRow = (
    <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" onClick={() => take()} disabled={!previewRole || Boolean(busy) || (previewIsOnAir && !changedLook)} data-testid="control-take"
        style={{ flex: 1, minHeight: 56, borderRadius: 28, background: 'var(--red)', color: '#fff', fontSize: 18, fontWeight: 700, opacity: !previewRole || busy || (previewIsOnAir && !changedLook) ? 0.45 : 1 }}>
        {busy === 'take' ? 'Taking' : previewIsOnAir ? 'On air' : `Take ${previewRole ? labelOf(previewRole) : ''}`}
      </button>
      <button type="button" onClick={useLook} disabled={!changedLook || Boolean(busy)} data-testid="control-use-look"
        style={{ flex: 1, minHeight: 56, borderRadius: 28, background: 'rgba(253,255,252,0.12)', color: 'var(--porcelain)', fontSize: 16, fontWeight: 700, opacity: !changedLook || busy ? 0.45 : 1 }}>
        {busy === 'look' ? 'Sending' : 'Use this look'}
      </button>
    </div>
  );
  const camerasRow = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={heading}>CAMERAS</div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }} data-testid="control-feeds">
        {cameras.map((cam, i) => (
          <FeedTile key={cam.identity} camera={cam} number={wide ? i + 1 : null} air={onAirCam?.identity === cam.identity} picked={previewCam?.identity === cam.identity}
            onPick={() => setPicked(cam.identity)} onTake={() => take(cam, false)} />
        ))}
        {!cameras.length ? <div className="v-muted" style={{ fontSize: 15, padding: '8px 0' }}>{linkState === 'live' ? (live ? 'No camera is sending yet.' : 'Cameras appear here when the show is open on the main device.') : 'Connecting to the show'}</div> : null}
      </div>
    </section>
  );
  const lookRow = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={heading}>LOOK{previewRole ? ` · ${labelOf(previewRole).toUpperCase()}` : ''}</div>
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
        {LOOK_CHOICES.map((l) => (
          <button key={l.key} type="button" disabled={!previewRole} aria-pressed={trying.lut === l.key} title={l.note} data-testid={`control-look-${l.key}`}
            onClick={() => setDraft({ lut: l.key, strength: l.key === 'none' ? 1 : trying.strength || 1 })} style={chip(trying.lut === l.key, !previewRole)}>{l.label}</button>
        ))}
      </div>
      {lookIsOn(trying) ? (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, minHeight: 44 }}>
          <span style={{ width: 76 }}>How much</span>
          <input type="range" min="10" max="100" step="5" value={Math.round((trying.strength || 1) * 100)} data-testid="control-strength"
            onChange={(e) => setDraft({ lut: trying.lut, strength: Number(e.target.value) / 100 })} style={{ flex: 1, minHeight: 44 }} />
          <span style={{ width: 44, textAlign: 'right' }}>{Math.round((trying.strength || 1) * 100)}%</span>
        </label>
      ) : null}
    </section>
  );
  const transitionRow = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={heading}>TRANSITION</div>
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
        {TRANSITION_CHOICES.map((t) => (
          <button key={t.key} type="button" aria-pressed={program.transition.type === t.key} data-testid={`control-transition-${t.key}`}
            onClick={() => change({ transition: { type: t.key } })} style={chip(program.transition.type === t.key)}>{t.label}</button>
        ))}
      </div>
      {wide && program.transition.type !== 'cut' ? (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, minHeight: 44 }}>
          <span style={{ width: 76 }}>How long</span>
          <input type="range" min="100" max={MAX_TRANSITION_MS} step="50" value={program.transition.durationMs || TRANSITIONS[program.transition.type].durationMs} data-testid="control-transition-length"
            onChange={(e) => change({ transition: { type: program.transition.type, durationMs: Number(e.target.value) } })} style={{ flex: 1, minHeight: 44 }} />
          <span style={{ width: 56, textAlign: 'right' }}>{((program.transition.durationMs || 0) / 1000).toFixed(2)} s</span>
        </label>
      ) : null}
    </section>
  );
  const addRow = (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={heading}>ADD A CAMERA</div>
      {!adding || adding.error ? (
        <>
          <button type="button" onClick={addCamera} data-testid="control-add-camera" style={{ ...chip(false), alignSelf: 'flex-start', fontWeight: 700 }}>Add a camera</button>
          {adding?.error ? <div style={{ color: 'var(--orange)', fontSize: 15 }} role="alert">{adding.error}</div> : null}
        </>
      ) : adding.busy ? <div className="v-muted">Making a code</div> : (
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }} data-testid="control-add-panel">
          {adding.qr ? <img src={adding.qr} alt="A code to scan with the phone that will be the camera" width={160} height={160} style={{ borderRadius: 8, background: '#fff' }} /> : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 200, flex: 1 }}>
            <div style={{ fontSize: 15 }}>This will be the <strong>{labelOf(adding.role)}</strong> camera. Scan the code with the phone, or type it into the Loudentify app under Join as a camera.</div>
            <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: 4 }} data-testid="control-add-code">{adding.code}</div>
            <a href={pairLink(adding.code)} target="_blank" rel="noreferrer" data-testid="control-add-this-computer" style={{ ...chip(false), display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', fontWeight: 700 }}>Use this computer&rsquo;s camera</a>
            <button type="button" onClick={() => setAdding(null)} style={{ ...chip(false), alignSelf: 'flex-start' }}>Done</button>
          </div>
        </div>
      )}
    </section>
  );
  const head = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, flex: 1, minWidth: 0 }} className="v-ellipsis">Controller · {show.title || 'Your show'}</h1>
      <span style={{ padding: '4px 10px', borderRadius: 999, fontSize: 13, fontWeight: 700, background: live ? 'var(--red)' : 'rgba(253,255,252,0.15)', color: '#fff' }}>{live ? 'LIVE' : 'NOT LIVE YET'}</span>
      <button type="button" onClick={() => change({ mode: program.mode === 'manual' ? 'auto' : 'manual' })} aria-pressed={program.mode === 'manual'} data-testid="control-director" style={chip(program.mode === 'manual')}>
        Director: {program.mode === 'manual' ? 'Manual' : 'Auto'}
      </button>
    </div>
  );

  return (
    <div style={{ padding: wide ? 20 : 12, display: 'flex', flexDirection: 'column', gap: 14, color: 'var(--porcelain)', maxWidth: 1280, margin: '0 auto' }} data-testid="control-screen" data-wide={wide ? '1' : '0'}>
      {head}
      {/* Perform, and End performance (Korey, 20 Dec): a song inside the show. The board's own bar and words. */}
      {live && show.performance_mode !== 'versus' ? (
        <div className="v-live"><PerformBar program={program} cameras={cameras.length} onStart={(direction) => change({ perform: 'start', direction })} onEnd={() => change({ perform: 'end' })} /></div>
      ) : null}
      {linkState !== 'live' ? <div role="status" style={{ padding: '8px 12px', borderRadius: 10, background: 'rgba(253,255,252,0.12)', fontSize: 15 }}>{linkState === 'connecting' ? 'Connecting to the show' : 'Reconnecting to the show'}</div> : null}
      <div style={{ fontSize: 14 }} className="v-muted">This screen sends no picture and no sound. It changes what viewers see.</div>
      {wide ? (
        // The advanced layout: the two windows and the desk side by side.
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 280px) minmax(200px, 280px) minmax(320px, 1fr)', gap: 20, alignItems: 'start' }}>
          {programWindow}
          {previewWindow}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {takeRow}
            {said ? <div role="status" style={{ color: 'var(--orange)', fontSize: 15 }} data-testid="control-said">{said}</div> : null}
            {camerasRow}
            {lookRow}
            {transitionRow}
            <div className="v-muted" style={{ fontSize: 13 }}>Keys: 1, 2, 3 pick a camera. Enter takes it. A switches the director between Auto and Manual. Double-click a camera to take it straight away.</div>
            {addRow}
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{programWindow}{previewWindow}</div>
          {takeRow}
          {said ? <div role="status" style={{ color: 'var(--orange)', fontSize: 15 }} data-testid="control-said">{said}</div> : null}
          {camerasRow}
          {lookRow}
          {transitionRow}
          {addRow}
        </>
      )}
    </div>
  );
}
