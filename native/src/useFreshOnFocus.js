// Keeps a list on screen up to date for as long as it is being looked at.
// The rules and the reason are in lib/freshList.js.
//
// It asks when the screen comes into view, when the app comes back to
// the front, and every twenty seconds in between. It stops when the
// screen is behind another one, so a tab nobody is looking at costs
// nothing. Returns whether the screen is in view, which a screen that
// plays video needs for the same reason.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from 'expo-router';
import { dueForReload, FRESH_EVERY_MS, FRESH_MIN_GAP_MS } from '@loud/lib/freshList.js';

export function useFreshOnFocus(load, { enabled = true, everyMs = FRESH_EVERY_MS, minGapMs = FRESH_MIN_GAP_MS } = {}) {
  const focused = useIsFocused();
  const last = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!focused || !enabled) return undefined;
    const ask = () => {
      if (!dueForReload({ lastAskedAt: last.current, minGapMs })) return;
      last.current = Date.now();
      try { loadRef.current?.(); } catch { /* the next ask tries again */ }
    };
    ask();
    const t = setInterval(ask, everyMs);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') ask(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [focused, enabled, everyMs, minGapMs]);
  return focused;
}
