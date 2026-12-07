'use client';
// components/settings/AudioSettingsScreen.jsx — Settings, Audio.
//
// The artist's vocal settings: the seven controls and the effects switch
// the phone's Settings, Audio has, saved to the same place through the
// same route (/api/artist/audio), so a sound set on one is the sound on
// the other. Until 7 Dec 2026 the website had no screen for them and did
// not read them (lib/audio/savedChain.js).
//
// Listen builds the show's own sound chain on the chosen microphone
// (lib/audioHost.js), so each control is heard as it moves and the level
// bar is the level a show would send. Nothing is opened until Listen is
// pressed, and it is closed on leaving.
//
// Each change saves on its own, a moment after the last one, so nothing
// is lost by leaving and a dragged slider is one save, not fifty.
//
// States: loading, signed out, not an artist, could not load (retry),
// offline (changes wait), saving, saved, not saved (try again).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { CONTROLS, PRESET, normaliseChain, clampControl, isPreset } from '../../lib/audio/chain.js';
import { CHAIN_GROUPS, readOut } from '../../lib/audio/chainGroups.js';
import { readSavedChain, writeSavedChain } from '../../lib/audio/savedChain.js';
import { readChoice, groupDevices, pickDevice, deviceLabel } from '../../lib/deviceChoice.js';
import { levelDb, meterFraction } from '../../lib/audio/meter.js';
import { createPilotAudioTrack, applyChainSettings, tuneMonitorEnabled } from '../../lib/audioProcessing';
import { ensureAudioGraph, releaseAudioHost, getAudioHost, setHostChain } from '../../lib/audioHost';
import { ErrorState, Skeleton, useOnline } from '../viewer/States';
import { Back } from '../viewer/Icons';

const SAVE_AFTER_MS = 500;

export default function AudioSettingsScreen() {
  const router = useRouter();
  const { session, profile, loading, accessToken } = useSession();
  const online = useOnline();
  const artist = profile?.role === 'artist';
  const [settings, setSettings] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [save, setSave] = useState('idle');   // idle | saving | saved | error
  const [listening, setListening] = useState(false);
  const [listenError, setListenError] = useState(null);
  const [hearing, setHearing] = useState(false);
  const [level, setLevel] = useState(0);
  const [micName, setMicName] = useState('');
  const timer = useRef(null);
  const latest = useRef(null);
  const raf = useRef(0);
  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session, router]);

  const load = useCallback(async () => {
    setLoadError(false);
    const got = await readSavedChain({ accessToken });
    if (!got) { setLoadError(true); return; }
    setSettings(got.settings); latest.current = got.settings;
  }, [accessToken]);
  useEffect(() => { if (accessToken && artist) load(); }, [accessToken, artist, load]);

  // Which microphone Listen will open: the one chosen in Devices or Kit Check.
  useEffect(() => {
    (async () => {
      try {
        const { mics } = groupDevices(await navigator.mediaDevices.enumerateDevices());
        const picked = pickDevice(mics, readChoice(window.localStorage).micId);
        setMicName(picked.device && picked.device.label ? deviceLabel(picked.device, 0) : '');
      } catch { /* the name is a nicety */ }
    })();
  }, [listening]);

  const push = useCallback(async () => {
    setSave('saving');
    const r = await writeSavedChain({ accessToken, settings: latest.current });
    setSave(r.ok ? 'saved' : 'error');
  }, [accessToken]);

  /** Apply a change here at once, to the running chain if there is one, and save it shortly after. */
  function change(fn) {
    const next = normaliseChain(fn({ ...latest.current }));
    latest.current = next;
    setSettings(next);
    const host = getAudioHost();
    if (listening && host.nodes) { try { applyChainSettings(host.nodes, next); setHostChain(next); } catch { /* the chain went; the setting is still saved */ } }
    clearTimeout(timer.current);
    timer.current = setTimeout(push, SAVE_AFTER_MS);
  }

  const stopListening = useCallback(() => {
    cancelAnimationFrame(raf.current);
    releaseAudioHost('left audio settings');
    setListening(false); setHearing(false); setLevel(0);
  }, []);
  // Leaving closes the microphone. A change still waiting to be saved is sent first.
  useEffect(() => () => { cancelAnimationFrame(raf.current); releaseAudioHost('left audio settings'); }, []);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); if (latest.current && accessToken) writeSavedChain({ accessToken, settings: latest.current }); } }, [accessToken]);

  async function listen() {
    setListenError(null);
    try {
      const host = await ensureAudioGraph(() => createPilotAudioTrack({ deviceId: readChoice(window.localStorage).micId || null }));
      if (host.audioContext?.state === 'suspended') await host.audioContext.resume().catch(() => {});
      applyChainSettings(host.nodes, latest.current); setHostChain(latest.current);
      const an = host.nodes.outputAnalyser || host.nodes.inputAnalyser;
      const buf = new Float32Array(an.fftSize);
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let peak = 0; for (let i = 0; i < buf.length; i += 1) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
        setLevel(meterFraction(levelDb(peak)));
        raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
      setListening(true);
    } catch (e) {
      setListenError(e?.name === 'NotAllowedError' ? 'The browser is not allowed to use the microphone. Allow it for this site (the icon beside the address), then press Listen again.' : 'The microphone could not be opened. Check one is plugged in and not in use by another app.');
    }
  }
  function toggleHearing() {
    const host = getAudioHost(); if (!host.nodes) return;
    const on = !hearing;
    try { tuneMonitorEnabled(host.nodes, on); setHearing(on); } catch { /* the chain went */ }
  }

  if (loading || !session || !profile || (artist && !settings && !loadError)) return <div className="v-screen" role="status" aria-label="Loading"><Skeleton w={160} h={34} /><Skeleton h={180} /><Skeleton h={320} /></div>;
  if (!artist) return <div className="v-screen"><ErrorState title="Audio settings are for artists" body="The sound of a show is set by the artist whose show it is. Become an artist from your account first." retry={false} backHref="/settings" backLabel="Back to settings" /></div>;
  if (loadError) return <div className="v-screen"><ErrorState title="We could not read your audio settings" body="Your saved settings are safe. This is the reading of them that failed." onRetry={load} backHref="/settings" backLabel="Back to settings" /></div>;

  const s = settings;
  const preset = isPreset(s);
  const saveLine = !online ? 'Offline: changes save when you are back' : save === 'saving' ? 'Saving' : save === 'saved' ? 'Saved' : save === 'error' ? 'Not saved' : '';

  return (
    <div className="v-screen v-settings" data-testid="settings-audio">
      <div className="v-row" style={{ gap: 12 }}>
        <a href="/settings" aria-label="Back to settings" className="v-icon-btn v-btn-ghost-light"><Back /></a>
        <div className="v-col" style={{ gap: 4, flex: 1, minWidth: 0 }}>
          <h1 className="v-h1">Audio</h1>
          <span className="v-muted">Your vocal settings. Saved once, and used by your shows on this site and on your phone.</span>
        </div>
        <span role="status" className="v-muted" style={{ fontSize: 14, color: save === 'error' ? 'var(--orange)' : undefined }} data-testid="audio-save-state">{saveLine}</span>
      </div>
      {save === 'error' ? <div className="v-error" role="alert"><span>Your last change was not saved. It is kept on this page.</span><button type="button" className="v-btn v-btn-ghost-light" onClick={push}>Try again</button></div> : null}

      <section className="v-card-light v-col v-settings-card" aria-labelledby="audio-chain">
        <h2 className="v-h2" id="audio-chain">Your vocal chain</h2>
        <div className="v-row" style={{ gap: 12 }}>
          <span className="v-col" style={{ flex: 1, gap: 2 }}>
            <strong style={{ fontSize: 17 }}>{s.effectsOn ? 'Effects on' : 'Effects off'}</strong>
            <span className="v-muted" style={{ fontSize: 14 }}>{s.effectsOn ? 'Your voice goes out with the settings below on it.' : 'Your voice goes out as the microphone hears it.'}</span>
          </span>
          <button type="button" className="v-switch v-tap" role="switch" aria-checked={s.effectsOn} aria-label={s.effectsOn ? 'Effects on' : 'Effects off'} onClick={() => change((d) => ({ ...d, effectsOn: !d.effectsOn }))} data-testid="audio-effects"><i /></button>
        </div>
        <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className="v-muted" style={{ fontSize: 14, flex: '1 1 200px' }} data-testid="audio-preset-line">{preset ? 'Using the tested preset.' : 'Tuned by you.'}</span>
          {!preset ? <button type="button" className="v-btn v-btn-ghost-light" onClick={() => change((d) => ({ ...d, ...PRESET }))} data-testid="audio-reset">Back to the preset</button> : null}
        </div>
      </section>

      <section className="v-card-light v-col v-settings-card" aria-labelledby="audio-listen">
        <div className="v-col" style={{ gap: 2 }}>
          <h2 className="v-h2" id="audio-listen">Tune by ear</h2>
          <span className="v-muted" style={{ fontSize: 14 }}>Listen opens {micName ? <strong>{micName}</strong> : 'your microphone'} through the same chain a show uses, so you hear each control as it moves. Change the microphone in <a href="/settings/devices" className="v-kit-link">Devices</a>.</span>
        </div>
        <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className={`v-btn ${listening ? 'v-btn-ghost-light' : 'v-btn-teal'}`} onClick={() => (listening ? stopListening() : listen())} data-testid="audio-listen">{listening ? 'Stop listening' : 'Listen'}</button>
          {listening ? (
            <span className="v-row" style={{ gap: 10 }}>
              <button type="button" className="v-switch v-tap" role="switch" aria-checked={hearing} aria-label="Hear yourself" onClick={toggleHearing} data-testid="audio-hear"><i /></button>
              <span className="v-col" style={{ gap: 0 }}><strong style={{ fontSize: 15 }}>Hear yourself</strong><span className="v-muted" style={{ fontSize: 14 }}>Wear earphones first, or it will howl.</span></span>
            </span>
          ) : null}
        </div>
        <div className="v-col" style={{ gap: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Level going out</span>
          <div className="v-meter" role="meter" aria-label="Level going out" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} data-testid="audio-meter"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
        </div>
        {listenError ? <span role="alert" style={{ color: 'var(--orange)', fontSize: 14 }}>{listenError}</span> : null}
      </section>

      {CHAIN_GROUPS.map((g) => (
        <section key={g.title} className="v-card-light v-col v-settings-card" aria-label={g.title} style={{ opacity: s.effectsOn || g.title === 'Input' || g.title === 'Output' ? 1 : 0.72 }}>
          <div className="v-col" style={{ gap: 2 }}>
            <h2 className="v-h2">{g.title}</h2>
            <span className="v-muted" style={{ fontSize: 14 }}>{g.note}</span>
          </div>
          {g.of.map((key) => {
            const c = CONTROLS.find((x) => x.key === key);
            const set = (v) => change((d) => ({ ...d, [key]: clampControl(key, Math.round(v / c.step) * c.step) }));
            return (
              <div key={key} className="v-audio-control">
                <label htmlFor={`audio-${key}`} style={{ fontSize: 16, fontWeight: 700 }}>{c.label}</label>
                <output htmlFor={`audio-${key}`} style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }} data-testid={`audio-value-${key}`}>{readOut(key, s[key])}</output>
                <div className="v-row" style={{ gap: 8, gridColumn: '1 / -1' }}>
                  <button type="button" className="v-icon-btn v-btn-ghost-light" aria-label={`${c.label} down`} onClick={() => set(s[key] - c.step)} disabled={s[key] <= c.min} data-testid={`audio-down-${key}`}>−</button>
                  <input id={`audio-${key}`} type="range" min={c.min} max={c.max} step={c.step} value={s[key]} onChange={(e) => set(Number(e.target.value))} aria-valuetext={readOut(key, s[key])} data-testid={`audio-range-${key}`} />
                  <button type="button" className="v-icon-btn v-btn-ghost-light" aria-label={`${c.label} up`} onClick={() => set(s[key] + c.step)} disabled={s[key] >= c.max} data-testid={`audio-up-${key}`}>+</button>
                </div>
              </div>
            );
          })}
          {!s.effectsOn && g.title !== 'Input' && g.title !== 'Output' ? <span className="v-muted" style={{ fontSize: 14 }}>Not heard while effects are off. You can still set it.</span> : null}
        </section>
      ))}

      <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <a className="v-btn v-btn-ghost-light" href="/artist/kit-check">Run Kit Check</a>
        <a className="v-btn v-btn-ghost-light" href="/settings/devices">Devices</a>
      </div>
    </div>
  );
}
