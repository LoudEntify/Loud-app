// What the app saw, sent to the server so a fault can be read afterwards.
//
// Until 2 December every fault Korey found on his phone had to be worked
// out from what the server happened to log. End show failing was found
// that way, and so was Discover not reloading, but "changing looks did
// not work" and "manual controls do not work" left nothing behind to
// read. docs/CLAUDE.md: "Instrument before fixing."
//
// This writes to the journey events the website already keeps
// (POST /api/events, table journey_events). It carries no names, no
// messages and nothing typed: the route drops those, and nothing here
// sends them. Each line is an event name and a few short facts.
//
// It never throws, never waits, and never shows the user anything. A
// report that could not be sent is dropped.
import { api } from './api';
import { viewerDeviceId } from './viewMeter';

let queue = [];
let timer = null;

async function flush() {
  timer = null;
  const events = queue; queue = [];
  if (!events.length) return;
  try {
    const viewerId = await viewerDeviceId();
    await api('/api/events', { method: 'POST', body: { viewerId, events } });
  } catch { /* dropped */ }
}

/**
 * @param event  a short name, such as 'cut_taken'
 * @param props  short facts: strings up to 120 characters, numbers, true or false
 * @param showId the show it happened in, when there is one
 */
export function report(event, props = {}, showId = null) {
  try {
    const clean = {};
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null) continue;
      clean[k] = typeof v === 'string' ? v.slice(0, 120) : typeof v === 'number' || typeof v === 'boolean' ? v : String(v).slice(0, 120);
    }
    clean.at = Date.now();
    queue.push({ event: `app_${String(event).slice(0, 56)}`, props: clean, showId: showId || undefined });
    if (queue.length > 40) queue = queue.slice(-40);
    if (!timer) timer = setTimeout(flush, 1500);
  } catch { /* never in the way */ }
}
