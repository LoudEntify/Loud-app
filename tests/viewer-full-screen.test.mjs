// The show full screen for the person watching on a phone, with the
// artist's chat box and the Vote, Support and Share buttons (Korey,
// 1 Dec). A laptop keeps its frame, and may fill the screen only for a
// landscape show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerLayout, pictureFit, bubblesFor, BUBBLES_SHOWN, voteButtonState, canMaximise } from '../lib/viewerLayout.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const phone = { width: 390, height: 844 };
const laptop = { width: 1440, height: 900 };

test('full screen whenever the show is watched on Loudentify; framed only for YouTube', () => {
  assert.equal(viewerLayout({ delivery: 'loudentify-live' }), 'full');
  assert.equal(viewerLayout({ delivery: 'fixture' }), 'full');
  assert.equal(viewerLayout({ delivery: 'loudentify-llhls' }), 'full');
  assert.equal(viewerLayout({ delivery: 'youtube' }), 'framed', 'nothing may sit over YouTube\'s player');
  assert.equal(viewerLayout({}), 'framed', 'a show that does not say is treated as YouTube, the careful answer');
  assert.equal(viewerLayout(null), 'framed');
});

test('a show the same way up as the screen fills it; one that is not is shown whole', () => {
  assert.equal(pictureFit({ orientation: 'portrait' }, phone), 'cover');
  assert.equal(pictureFit({}, phone), 'cover', 'portrait is the default shape');
  assert.equal(pictureFit({ orientation: 'landscape' }, phone), 'contain', 'filling an upright phone would cut away most of a landscape show');
  assert.equal(pictureFit({ orientation: 'landscape' }, { width: 844, height: 390 }), 'cover', 'the phone turned on its side');
  assert.equal(pictureFit({ orientation: 'portrait' }, { width: 844, height: 390 }), 'contain');
});

test('a few messages sit over the picture, the newest last', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, author: 'A', body: `m${i + 1}` }));
  const shown = bubblesFor(many);
  assert.equal(shown.length, BUBBLES_SHOWN);
  assert.deepEqual(shown.map((c) => c.id), [27, 28, 29, 30]);
  assert.deepEqual(bubblesFor([{ id: 1, author: 'A', body: 'hi' }]).map((c) => c.id), [1]);
  assert.deepEqual(bubblesFor([{ id: 1 }, null, { body: 'no id' }, { id: 2, body: 'ok' }]).map((c) => c.id), [2], 'anything that is not a message is left out');
  assert.deepEqual(bubblesFor(null), []);
});

test('the Vote button shows when a vote is waiting for this viewer', () => {
  const vote = { id: 'p1', body: 'Which next?', options: ['A', 'B'] };
  assert.equal(voteButtonState({}), 'none');
  assert.equal(voteButtonState({ prompt: vote, myVote: null }), 'waiting');
  assert.equal(voteButtonState({ prompt: vote, myVote: 0 }), 'done', 'choice 0 is an answer');
  assert.equal(voteButtonState({ prompt: { id: 'p2', body: 'How are we doing?', options: [] } }), 'done', 'a question with nothing to pick is not a vote waiting');
});

test('a laptop may fill the screen only for a landscape show', () => {
  assert.equal(canMaximise({ delivery: 'loudentify-live', orientation: 'landscape' }, laptop), true);
  assert.equal(canMaximise({ delivery: 'loudentify-live', orientation: 'portrait' }, laptop), false, 'a portrait show full screen on a laptop is a thin strip');
  assert.equal(canMaximise({ delivery: 'loudentify-live', orientation: 'landscape' }, phone), false);
  assert.equal(canMaximise({ delivery: 'youtube', orientation: 'landscape' }, laptop), false, 'YouTube has its own full screen button');
  const web = read('components/viewer/ShowScreen.jsx');
  assert.match(web, /\{live && canFill && sideButton\('Full screen', Bigger, maximise, \{ testid: 'maximise' \}\)\}/);
  assert.match(web, /canMaximise\(show, \{ width: window\.innerWidth, height: window\.innerHeight \}\)/);
});

test('the phone screen has both layouts, and the full one is the wireframe', () => {
  const src = read('native/app/show/[id].js');
  assert.match(src, /if \(viewerLayout\(show\) === 'full'\) \{/);
  const full = src.slice(src.indexOf("if (viewerLayout(show) === 'full') {"), src.indexOf('// ── FRAMED: the show in YouTube'));
  const framed = src.slice(src.indexOf('// ── FRAMED: the show in YouTube'), src.indexOf('/** SupportSheet.dc.html'));
  // The picture is given the whole screen and fitted to the show's shape.
  assert.match(full, /<Player ref=\{playerRef\} show=\{show\} width=\{w\} height=\{h\} fit=\{pictureFit\(show, \{ width: w, height: h \}\)\} onState=\{setPlayerState\} \/>/);
  // Vote, Support and Share down the right, as agreed; Report kept reachable.
  for (const id of ['show-vote', 'show-support', 'show-share', 'show-report']) assert.ok(full.includes(`testID="${id}"`), `${id} is on the full screen`);
  // The same chat box in both layouts, which is the artist's (smiley, words, paper plane).
  assert.ok(/chatHidden \? .* : chatBox\}/.test(full) && framed.includes('{chatBox}'));
  assert.equal((src.match(/<ChatBox/g) || []).length, 1, 'one chat box, used twice');
  assert.match(read('native/app/artist/console/[id].js'), /<ChatBox/);
  // Each column button is a full touch target.
  assert.match(src, /function ColumnButton[\s\S]{0,700}height: 60/);
  // Share really shares, in both layouts.
  assert.equal((src.match(/say\('Link copied'\)/g) || []).length, 0, 'no more toast pretending to share');
  assert.match(src, /RNShare\.share\(/);
  // The framed layout still has nothing over the player: the player is not inside an overlay.
  assert.match(framed, /Nothing over the frame/);
  // The room player can show a landscape picture whole.
  // Since 2 Dec the room player draws through the stage, which is where the fit is applied.
  assert.match(read('native/src/player/LiveRoom.js'), /<ProgramStage[\s\S]*fit=\{fit\}/);
  assert.match(read('native/src/player/ProgramStage.js'), /fit=\{L && wholeRole\(L\.role\) \? 'contain' : L && !corner \? fit : 'cover'\}/);
});
