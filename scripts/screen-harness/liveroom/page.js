import { createLiveRoomSource } from '../../../lib/player/liveRoom.js';
import { person } from './fake-livekit.js';
import { audienceRoomOf, isProgramIdentity } from '../../../lib/player/feedRules.js';

// The page sets itself up from its address and asks for sound by
// itself, as the real player frame does. Nothing here is started by the
// test reaching in, because a browser counts that as the person having
// touched the page, and then it never refuses sound.
//
// `rooms` in the address is { roomName: [[identity, opts], …] }: who is
// in the show's own room and who is in its audience room.
const want = JSON.parse(decodeURIComponent(location.hash.slice(1) || '%7B%7D'));
const W = globalThis.__world;
globalThis.__person = person;
globalThis.__states = [];
W.asks = [];
for (const [name, people] of Object.entries(want.rooms || {})) W.places[name] = { people: people.map(([identity, opts]) => person(identity, opts)), metadata: want.metadata?.[name] || '' };

// The pretend server's answer to "where do I watch?" (the real one is
// app/api/viewer/show/[id]/feed/route.js): the audience room if the
// final product is in it, the show's own room if not.
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const url = String(input?.url || input);
  const m = /\/api\/viewer\/show\/([^/]+)\/feed\?(.*)$/.exec(url);
  if (!m) return realFetch(input, init);
  if (W.down) throw new TypeError('Failed to fetch');
  const q = new URLSearchParams(m[2]);
  const show = want.show;
  const audience = audienceRoomOf(show.room_name);
  const there = (W.places[audience]?.people || []).some((p) => isProgramIdentity(p.identity));
  const mode = q.get('want') === 'direct' || !there || W.sayDirect ? 'direct' : 'program';
  W.asks.push({ want: q.get('want'), check: q.get('check') === '1', identity: q.get('identity'), mode });
  const body = q.get('check') === '1' ? { mode } : { mode, room: mode === 'program' ? audience : show.room_name, url: 'wss://pretend', token: mode === 'program' ? audience : show.room_name };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};

if (want.show) {
  const src = createLiveRoomSource(want.show);
  globalThis.__src = src;
  src.mount(document.getElementById('box'), { autoplay: true, muted: true, onState: (s) => globalThis.__states.push(s) });
  setTimeout(() => src.unmute(), 400);
}
