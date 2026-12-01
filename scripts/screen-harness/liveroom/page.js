import { createLiveRoomSource } from '../../../lib/player/liveRoom.js';
import { person } from './fake-livekit.js';

// The page sets itself up from its address and asks for sound by
// itself, as the real player frame does. Nothing here is started by the
// test reaching in, because a browser counts that as the person having
// touched the page, and then it never refuses sound.
const want = JSON.parse(decodeURIComponent(location.hash.slice(1) || '%7B%7D'));
const W = (globalThis.__world = globalThis.__world || { rooms: [], down: false, people: [], metadata: '' });
globalThis.__person = person;
globalThis.__states = [];
W.people = (want.people || []).map(([identity, opts]) => person(identity, opts));
W.metadata = want.metadata || '';
if (want.show) {
  const src = createLiveRoomSource(want.show);
  globalThis.__src = src;
  src.mount(document.getElementById('box'), { autoplay: true, muted: true, onState: (s) => globalThis.__states.push(s) });
  setTimeout(() => src.unmute(), 400);
}
