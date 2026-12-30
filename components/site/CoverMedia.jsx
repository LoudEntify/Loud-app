'use client';

// A show's cover on the website: a picture, or a short video that plays
// round and round, silent until its speaker button is pressed
// (lib/showCover.js, Korey 1 Dec point 8). Only one cover is heard at a
// time (lib/coverSound.js).
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { coverKindOfUrl } from '../../lib/showCover';
import { coverSound } from '../../lib/coverSound';

export default function CoverMedia({ url, soundKey = null, button = true }) {
  const kind = coverKindOfUrl(url);
  const key = soundKey || url;
  const heard = useSyncExternalStore(coverSound.subscribe, () => coverSound.isOn(key), () => false);
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.muted = !heard; }, [heard]);
  useEffect(() => () => coverSound.release(key), [key]);
  if (!kind) return null;
  if (kind === 'picture') return <img src={url} alt="" loading="lazy" decoding="async" />;
  return (
    <>
      <video ref={ref} src={url} autoPlay loop muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      {button ? (
        <button
          type="button"
          aria-label={heard ? 'Turn the sound off' : 'Turn the sound on'}
          aria-pressed={heard}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); coverSound.toggle(key); }}
          style={{ position: 'absolute', right: 10, bottom: 10, width: 44, height: 44, borderRadius: 22, border: 0, background: 'rgba(1,22,39,0.72)', color: '#fdfffc', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
            {heard ? <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
          </svg>
        </button>
      ) : null}
    </>
  );
}
