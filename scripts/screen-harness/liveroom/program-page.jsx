// The page LiveKit's recorder loads to compose the show's final product
// (components/ProgramFeedPage.jsx) in a real browser, against the
// pretend LiveKit. Only Next's router is stood in for: it hands the page
// the address the recorder would.
import React from 'react';
import { createRoot } from 'react-dom/client';
import ProgramFeedPage from '../../../components/ProgramFeedPage.jsx';
import { person } from './fake-livekit.js';

const want = JSON.parse(decodeURIComponent(location.hash.slice(1) || '%7B%7D'));
const W = globalThis.__world;
globalThis.__person = person;
globalThis.__want = want;
W.people = (want.people || []).map(([identity, opts]) => person(identity, opts));
W.metadata = want.metadata || '';
// What the walks read: the stage the page draws on.
globalThis.__src = { debug: () => window.__programStage?.debug() || null, sample: (i) => window.__programStage?.sample(i) || null };
createRoot(document.getElementById('root')).render(<ProgramFeedPage />);
