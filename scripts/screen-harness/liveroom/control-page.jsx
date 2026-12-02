// The website's controller (components/artist/ControlScreen.jsx) in a
// real browser, against the pretend LiveKit and a pretend server
// (control-run.mjs). Only two things are stood in for: Next's router and
// the signed-in session.
import React from 'react';
import { createRoot } from 'react-dom/client';
import ControlScreen from '../../../components/artist/ControlScreen.jsx';
import { person } from './fake-livekit.js';

const want = JSON.parse(decodeURIComponent(location.hash.slice(1) || '%7B%7D'));
const W = (globalThis.__world = globalThis.__world || { rooms: [], down: false, people: [], metadata: '' });
globalThis.__person = person;
W.people = (want.people || []).map(([identity, opts]) => person(identity, opts));
W.metadata = want.metadata || '';
createRoot(document.getElementById('root')).render(<ControlScreen showId="show-1" />);
