// The studio board (components/artist/StudioBoard.jsx) in a real browser,
// against the pretend LiveKit and a pretend server (studio-run.mjs).
// Stood in for: Next's router, the signed-in session, the publishing hook
// (this page sends no real camera) and the pilot's sound desk.
import React from 'react';
import { createRoot } from 'react-dom/client';
import StudioBoard from '../../../components/artist/StudioBoard.jsx';
import { person } from './fake-livekit.js';

const want = JSON.parse(decodeURIComponent(location.hash.slice(1) || '%7B%7D'));
const W = (globalThis.__world = globalThis.__world || { rooms: [], down: false, people: [], metadata: '' });
globalThis.__person = person;
globalThis.__publish = want.publish || { phase: 'live', elsewhere: false };
W.people = (want.people || []).map(([identity, opts]) => person(identity, opts));
W.metadata = want.metadata || '';
createRoot(document.getElementById('root')).render(<StudioBoard showId="show-1" />);
