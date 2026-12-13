'use client';
// components/settings/DevicesSettingsScreen.jsx — Settings, Devices.
//
// Korey, 7 Dec 2026: the website's Settings "should be more robust and be
// able to manage connected device as well", and from the brief the same
// day: "ability to choose sound card and camera from web browser".
//
// Two halves.
//
// This computer: which camera, which microphone or sound card and (where
// the browser allows it) which speakers this browser uses. The choice is
// kept in the browser (lib/deviceChoice.js) and is the one Kit Check and
// a show read. Test turns the camera and microphone on so the choice can
// be seen and heard to be right; nothing is turned on until it is asked
// for, because a settings page that lights the camera on its own is a
// page people stop trusting.
//
// Paired devices: every phone, tablet or second computer paired to this
// artist, from the same route the phone's Settings reads. Each row says
// what it is and whether it is there now. Add camera makes a code; Remove
// pulls one; unused codes can be cleared in one go. The list is read
// again every five seconds while this tab is in front, and not at all
// while it is in the background.
//
// States: loading, signed out, not an artist, error (retry), empty (no
// devices paired: add one), offline (the list keeps what it had), success.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { api } from '../../lib/viewerApi';
import { readChoice, writeChoice, groupDevices, deviceLabel, pickDevice, deviceConstraint, canChooseOutput } from '../../lib/deviceChoice.js';
import { deviceRows, connectedRoles, unusedIds, removeLine } from '../../lib/pairedDevices.js';
import { levelDb, meterFraction } from '../../lib/audio/meter.js';
import { ErrorState, Skeleton, useOnline } from '../viewer/States';
import { Back, Plus, Trash } from '../viewer/Icons';
import AddCamera from '../artist/AddCamera';
import CameraRemote from '../artist/board/CameraRemote';
import Techniques from '../artist/board/Techniques';

const LIST_EVERY_MS = 5000;
const STATE_WORD = { connected: 'Connected', away: 'Not connected', waiting: 'Waiting', expired: 'Ran out' };

export default function DevicesSettingsScreen() {
  const router = useRouter();
  const { session, profile, loading, accessToken } = useSession();
  const online = useOnline();
  const artist = profile?.role === 'artist';
  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session, router]);

  // ── This computer ──────────────────────────────────────────────
  const [choice, setChoice] = useState({ cameraId: null, micId: null, outputId: null });
  const [devices, setDevices] = useState({ cameras: [], mics: [], outputs: [] });
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState(null);
  const [level, setLevel] = useState(0);
  const [outputChoosable, setOutputChoosable] = useState(false);
  const [tone, setTone] = useState('idle');   // idle | playing | failed
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const audioRef = useRef(null);   // { ctx, raf }

  const listDevices = useCallback(async () => {
    try { setDevices(groupDevices(await navigator.mediaDevices.enumerateDevices())); } catch { /* the lists stay as they were */ }
  }, []);
  useEffect(() => {
    setChoice(readChoice(window.localStorage));
    setOutputChoosable(canChooseOutput(window.AudioContext?.prototype || window.webkitAudioContext?.prototype));
    listDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', listDevices);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', listDevices);
  }, [listDevices]);

  const stopTest = useCallback(() => {
    if (audioRef.current) { cancelAnimationFrame(audioRef.current.raf); audioRef.current.ctx.close().catch(() => {}); audioRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    if (videoRef.current) videoRef.current.srcObject = null;
    setLevel(0);
    setTesting(false);
  }, []);
  useEffect(() => stopTest, [stopTest]);

  const startTest = useCallback(async (using) => {
    stopTest();
    setTestError(null);
    const ask = (c) => navigator.mediaDevices.getUserMedia({ video: { ...deviceConstraint(c.cameraId), width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { ...deviceConstraint(c.micId), echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    let stream;
    try { stream = await ask(using); } catch (e) {
      // The chosen device has been unplugged: use whatever the browser gives, and say so.
      if (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError') {
        try { stream = await ask({ cameraId: null, micId: null }); setTestError('Your chosen camera or microphone is not plugged in, so this is the computer\'s own.'); } catch (e2) { e = e2; }
      }
      if (!stream) { setTestError(e?.name === 'NotAllowedError' ? 'The browser is not allowed to use the camera and microphone. Allow them for this site (the icon beside the address), then press Test again.' : 'No camera or microphone could be opened. Check one is plugged in and not in use by another app.'); return; }
    }
    streamRef.current = stream;
    if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}); }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      // A context made after a wait (the permission prompt) can start asleep, and an asleep one reads silence.
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      const state = { ctx, raf: 0 };
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let peak = 0; for (let i = 0; i < buf.length; i += 1) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
        setLevel(meterFraction(levelDb(peak)));
        state.raf = requestAnimationFrame(tick);
      };
      state.raf = requestAnimationFrame(tick);
      audioRef.current = state;
    } catch { /* the picture still shows; the bar stays empty */ }
    setTesting(true);
    listDevices();   // names are only given once a permission is
  }, [stopTest, listDevices]);

  function choose(change) {
    const next = writeChoice(window.localStorage, change);
    setChoice(next);
    if (testing && ('cameraId' in change || 'micId' in change)) startTest(next);
  }

  async function playTone() {
    setTone('playing');
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      if (choice.outputId && typeof ctx.setSinkId === 'function') await ctx.setSinkId(choice.outputId);
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.frequency.value = 440; gain.gain.value = 0;
      gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + 0.05);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.9);
      osc.connect(gain).connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 1);
      osc.onended = () => { ctx.close().catch(() => {}); setTone('idle'); };
    } catch { setTone('failed'); }
  }

  // ── Paired devices ─────────────────────────────────────────────
  const [list, setList] = useState({ state: 'loading', pairings: [], degraded: false });
  const [now, setNow] = useState(() => Date.now());
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(null);   // the id Remove was pressed on
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);

  const load = useCallback(async () => {
    if (!accessToken || !artist) return;
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'list' } }).catch(() => ({ ok: false }));
    setNow(Date.now());
    // A read that fails after one that worked keeps what it had: a list that
    // empties itself on a dropped request would look like cameras leaving.
    setList((was) => (r.ok ? { state: 'ready', pairings: r.data?.pairings || [], degraded: Boolean(r.data?.degraded) } : was.state === 'ready' ? was : { ...was, state: 'error' }));
  }, [accessToken, artist]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, LIST_EVERY_MS);
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onShow); };
  }, [load]);

  const rows = useMemo(() => deviceRows(list.pairings, now), [list.pairings, now]);
  const unused = useMemo(() => unusedIds(rows), [rows]);

  async function remove(ids) {
    setBusy(ids.length === 1 ? ids[0] : 'unused'); setActionError(null);
    const results = await Promise.all(ids.map((id) => api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'revoke', id } }).catch(() => ({ ok: false }))));
    setBusy(null); setConfirm(null);
    if (results.some((r) => !r.ok)) setActionError(ids.length === 1 ? 'That was not removed. Try again.' : 'Some were not removed. Try again.');
    load();
  }

  if (loading || !session || !profile) return <div className="v-screen" role="status" aria-label="Loading"><Skeleton w={160} h={34} /><Skeleton h={260} /><Skeleton h={220} /></div>;
  if (!artist) return <div className="v-screen"><ErrorState title="Devices are for artists" body="Cameras and sound are set up by the artist whose show it is. Become an artist from your account first." retry={false} backHref="/settings" backLabel="Back to settings" /></div>;

  const cameraPick = pickDevice(devices.cameras, choice.cameraId);
  const micPick = pickDevice(devices.mics, choice.micId);
  const outPick = pickDevice(devices.outputs, choice.outputId);
  const select = (id, label, kindList, picked, onPick, missingLine) => (
    <label className="v-field" htmlFor={id}>{label}
      <select id={id} value={picked.device?.deviceId || ''} onChange={(e) => onPick(e.target.value || null)} disabled={!kindList.length} data-testid={id}>
        {kindList.length ? kindList.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{deviceLabel(d, i)}</option>) : <option value="">None found yet</option>}
      </select>
      {picked.missing ? <span className="v-err" role="status">{missingLine}</span> : null}
    </label>
  );

  return (
    <div className="v-screen v-settings" data-testid="settings-devices">
      <div className="v-row" style={{ gap: 12 }}>
        <a href="/settings" aria-label="Back to settings" className="v-icon-btn v-btn-ghost-light"><Back /></a>
        <div className="v-col" style={{ gap: 4, flex: 1, minWidth: 0 }}>
          <h1 className="v-h1">Devices</h1>
          <span className="v-muted">The camera and sound this computer uses, and every device paired to your shows.</span>
        </div>
      </div>
      {!online ? <div className="v-error" role="status">You are offline. What is shown is the last we read.</div> : null}

      <section className="v-card-light v-col v-settings-card" aria-labelledby="devices-here" data-testid="devices-this-computer">
        <div className="v-col" style={{ gap: 2 }}>
          <h2 className="v-h2" id="devices-here">This computer</h2>
          <span className="v-muted" style={{ fontSize: 14 }}>Kit Check and your shows in this browser use what you choose here.</span>
        </div>
        <div className="v-settings-two">
          <div className="v-col" style={{ gap: 14, minWidth: 0 }}>
            {select('devices-camera', 'Camera', devices.cameras, cameraPick, (id) => choose({ cameraId: id }), 'Your chosen camera is not plugged in. The first one listed is used until it is back.')}
            {select('devices-mic', 'Microphone or sound card', devices.mics, micPick, (id) => choose({ micId: id }), 'Your chosen microphone is not plugged in. The first one listed is used until it is back.')}
            {outputChoosable
              ? select('devices-output', 'Where the sound plays', devices.outputs, outPick, (id) => choose({ outputId: id }), 'Your chosen speakers are not plugged in. The computer\'s own are used until they are back.')
              : <span className="v-muted" style={{ fontSize: 14 }}>This browser plays sound through the computer&apos;s own output. To choose speakers or earphones here, use Chrome or Edge.</span>}
            <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className={`v-btn ${testing ? 'v-btn-ghost-light' : 'v-btn-teal'}`} onClick={() => (testing ? stopTest() : startTest(choice))} data-testid="devices-test">{testing ? 'Stop the test' : 'Test camera and microphone'}</button>
              <button type="button" className="v-btn v-btn-ghost-light" onClick={playTone} disabled={tone === 'playing'} data-testid="devices-tone">{tone === 'playing' ? 'Playing' : 'Play a test sound'}</button>
            </div>
            {tone === 'failed' ? <span role="alert" style={{ color: 'var(--orange)', fontSize: 14 }}>The test sound could not be played through that output. Choose another and try again.</span> : null}
            {testError ? <span role="alert" style={{ color: 'var(--orange)', fontSize: 14 }} data-testid="devices-test-error">{testError}</span> : null}
          </div>
          <div className="v-col" style={{ gap: 10, minWidth: 0 }}>
            <div className="v-settings-preview" data-on={testing ? 'yes' : 'no'}>
              <video ref={videoRef} muted playsInline data-testid="devices-preview" />
              {!testing ? <span className="v-muted">Press Test to see your camera. Nothing is on until you do.</span> : null}
            </div>
            <div className="v-col" style={{ gap: 6 }}>
              <span style={{ fontSize: 14, fontWeight: 700 }}>Microphone level</span>
              <div className="v-meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} data-testid="devices-meter"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
              <span className="v-muted" style={{ fontSize: 14 }}>{testing ? 'Speak or play. The bar should move.' : 'The bar moves while a test is running.'}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="v-card-light v-col v-settings-card" aria-labelledby="devices-paired" data-testid="devices-paired">
        <div className="v-row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div className="v-col" style={{ gap: 2, flex: 1, minWidth: 220 }}>
            <h2 className="v-h2" id="devices-paired">Paired devices</h2>
            <span className="v-muted" style={{ fontSize: 14 }}>Phones, tablets and other computers that send a camera to your shows or control them. The same list as Settings, Devices on your phone.</span>
          </div>
          {!list.degraded ? <button type="button" className="v-btn v-btn-teal" onClick={() => setAdding(true)} disabled={adding} data-testid="devices-add"><Plus /> Add camera</button> : null}
        </div>
        {adding ? <AddCamera accessToken={accessToken} sendingRoles={connectedRoles(rows)} onClose={() => { setAdding(false); load(); }} testid="devices-add-panel" /> : null}
        {actionError ? <span role="alert" style={{ color: 'var(--orange)' }}>{actionError}</span> : null}

        {list.state === 'loading' ? <div role="status" aria-label="Loading" className="v-col" style={{ gap: 10 }}><Skeleton h={56} /><Skeleton h={56} /></div> : null}
        {list.state === 'error' ? <div className="v-error" role="alert"><span>We could not read your paired devices.</span><button type="button" className="v-btn v-btn-ghost-light" onClick={load}>Try again</button></div> : null}
        {list.state === 'ready' && list.degraded ? <div className="v-empty" data-testid="devices-degraded">Pairing more cameras is not switched on for this site yet. This computer&apos;s own camera still works in a show.</div> : null}
        {list.state === 'ready' && !list.degraded && rows.length === 0 ? <div className="v-empty" data-testid="devices-empty">No devices are paired. Press Add camera, then scan the code with the phone you want to use as a camera.</div> : null}
        {list.state === 'ready' && rows.length > 0 ? (
          <ul className="v-settings-devices" data-testid="devices-list">
            {rows.map((row) => (
              <li key={row.id} data-testid={`device-${row.id}`} data-state={row.state}>
                <span className="v-settings-dot" data-state={row.state} aria-hidden="true" />
                <span className="v-col" style={{ flex: '1 1 200px', gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 17, fontWeight: 700 }}>{row.title} <span className="v-settings-tag" data-state={row.state}>{STATE_WORD[row.state]}</span></span>
                  <span className="v-muted" style={{ fontSize: 14 }}>{confirm === row.id ? removeLine(row) : row.line}</span>
                </span>
                {confirm === row.id ? (
                  <span className="v-row v-settings-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="v-btn v-btn-ghost-light" onClick={() => remove([row.id])} disabled={busy === row.id} data-testid={`device-remove-yes-${row.id}`}>{busy === row.id ? 'Removing' : 'Yes, remove'}</button>
                    <button type="button" className="v-btn v-btn-ghost-light" onClick={() => setConfirm(null)}>Keep</button>
                  </span>
                ) : (
                  <button type="button" className="v-btn v-btn-ghost-light" onClick={() => setConfirm(row.id)} aria-label={`Remove ${row.title}`} data-testid={`device-remove-${row.id}`}><Trash /> Remove</button>
                )}
                {row.state === 'connected' && row.kind === 'camera' ? <CameraRemote pairing={list.pairings.find((p) => p.id === row.id) || { id: row.id }} accessToken={accessToken} onChanged={load} onError={setActionError} /> : null}
                {row.state === 'connected' && row.kind === 'camera' ? (
                  // The same panel the studio board has, here to try a camera's moves before a show.
                  <details className="v-devices-tech" data-testid={`devices-tech-${row.id}`}>
                    <summary>Shot sizes and moves</summary>
                    <Techniques pairing={list.pairings.find((p) => p.id === row.id) || { id: row.id }} title={row.title} accessToken={accessToken} onChanged={load} onError={setActionError} />
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {unused.length > 1 ? <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}><button type="button" className="v-btn v-btn-ghost-light" onClick={() => remove(unused)} disabled={busy === 'unused'} data-testid="devices-clear-unused">{busy === 'unused' ? 'Clearing' : `Clear ${unused.length} unused codes`}</button><span className="v-muted" style={{ fontSize: 14 }}>Codes nobody used. No paired device is touched.</span></div> : null}
        <span className="v-muted" style={{ fontSize: 14 }}>A show cuts between this computer&apos;s camera and up to two more. A device counts as connected while it has been heard from in the last two minutes.</span>
      </section>

      <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <a className="v-btn v-btn-ghost-light" href="/artist/kit-check" data-testid="devices-to-kit">Run Kit Check</a>
        <a className="v-btn v-btn-ghost-light" href="/settings/direction">Direction settings</a>
      </div>
    </div>
  );
}
