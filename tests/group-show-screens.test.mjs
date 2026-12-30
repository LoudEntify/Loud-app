// Group shows, piece 4: the screens on the website (docs/GROUP_SHOW.md).
// Booking one, the invite, the host's board and a guest's own screen.
//
// Korey, 7 Dec: "a button for performing with a sub-option to choose the
// performer, and another for talking". 30 Dec: only the performer is
// heard; the host can overrule.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onAirLine, seatLine, soundLine, guestLine } from '../lib/board/groupStageWords.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const seats = (onStage = null) => [
  { slot: 'a', host: true, accepted: true, me: false, onStage: onStage === 'a', name: 'Factz', username: 'factz' },
  { slot: 'b', host: false, accepted: true, me: true, onStage: onStage === 'b', name: 'Ada', username: 'ada' },
  { slot: 'c', host: false, accepted: true, me: false, onStage: onStage === 'c', name: null, username: 'tobi' },
  { slot: 'd', host: false, accepted: false, me: false, onStage: false, name: 'Mina', username: 'mina' },
];
const stage = (view, extra = {}) => { const on = view === 'conversation' ? null : view[0]; return { view, onStage: on, sound: on ? 'performer' : 'everyone', mySeat: 'b', host: false, seats: seats(on), ...extra }; };

test('the words: who viewers see, where each artist is, and who is heard', () => {
  assert.equal(onAirLine(stage('conversation')), 'ON AIR · EVERYONE TALKING');
  assert.equal(onAirLine(stage('a_performing')), 'ON AIR · FACTZ PERFORMING');
  assert.equal(onAirLine(stage('c_performing')), 'ON AIR · @TOBI PERFORMING', 'an artist with no display name is their username');
  assert.equal(onAirLine(null), 'ON AIR · EVERYONE TALKING');
  const s = stage('c_performing');
  assert.deepEqual(seatLine(s.seats[0], { inRoom: ['a', 'b', 'c'], live: true }), { name: 'Factz', tags: ['Host'], state: 'ready', canPerform: true });
  assert.deepEqual(seatLine(s.seats[1], { inRoom: ['a', 'c'], live: true }), { name: 'Ada', tags: ['You', 'Not in the show yet'], state: 'away', canPerform: true }, 'accepted, but their camera is not arriving');
  assert.deepEqual(seatLine(s.seats[2], { inRoom: ['a', 'c'], live: true }), { name: '@tobi', tags: ['On stage'], state: 'on_stage', canPerform: false });
  assert.deepEqual(seatLine(s.seats[3], { inRoom: [], live: true }), { name: 'Mina', tags: ['Has not accepted yet'], state: 'invited', canPerform: false }, 'an invite nobody accepted cannot be put on stage');
  assert.deepEqual(seatLine(s.seats[1], { inRoom: [], live: false }).tags, ['You'], 'before the show nobody is "not in the show yet"');
  assert.equal(soundLine(stage('conversation')), 'Everybody is heard while you talk.');
  assert.equal(soundLine(stage('a_performing')), 'Only Factz is heard. Everybody else is silent to viewers and to each other.');
  assert.equal(soundLine(stage('a_performing', { sound: 'everyone' })), 'Everybody is heard during Factz\'s performance.');
  assert.equal(guestLine(stage('conversation')), 'You are all talking. The host chooses who performs next.');
  assert.equal(guestLine(stage('b_performing')), 'You are on the main stage. Only you are heard.');
  assert.match(guestLine(stage('c_performing')), /Your microphone is not heard until the host calls everybody back/);
  // The host has opened it: nobody is told they are silent when they are not.
  assert.equal(guestLine(stage('b_performing', { sound: 'everyone' })), 'You are on the main stage. The host has let everybody be heard.');
  assert.match(guestLine(stage('c_performing', { sound: 'everyone' })), /your microphone is live/);
});

test('booking: Group is offered only where the server will book one, with the invited as usernames', () => {
  const screen = read('components/artist/ScheduleScreen.jsx');
  assert.match(screen, /setGroupOffered\(Boolean\(r\.ok && r\.data\?\.offers\?\.group\)\)/);
  assert.match(screen, /\.\.\.\(groupOffered \? \[\['group', 'Group'\]\] : \[\]\)/, 'not offered, not drawn');
  assert.match(screen, /form\.mode === 'group' \? form\.invitees\.split\(\/\[\\s,\]\+\/\)\.filter\(Boolean\) : undefined/);
  assert.match(screen, /validateBooking\(\{ \.\.\.form, invitees, startAt \}/, 'the same rules the server applies, before it is sent');
  assert.match(screen, /errors\.invitees && <span className="v-err">/);
  assert.match(read('app/api/artist/shows/route.js'), /offers: \{ group: groupShowsOn\(process\.env\) \}/);
});

test('the invite: says it is a group show, and accepting leads to the artist\'s own screen', () => {
  const screen = read('components/artist/InviteAcceptScreen.jsx');
  assert.match(screen, /const group = invite\?\.performanceMode === 'group';/);
  assert.match(screen, /How a group show works/);
  assert.match(screen, /href=\{`\/artist\/group\/\$\{show\.id\}`\}/);
  assert.match(screen, /done \|\| \(group && invite\.alreadyClaimed\)/, 'opened again after accepting, it still leads there');
  assert.match(screen, /How Versus works/, 'a Versus invite reads as it did');
});

test('the host\'s board: the whole room, the Stage section, and no Perform bar', () => {
  const board = read('components/artist/StudioBoard.jsx');
  assert.match(board, /const isGroup = show\?\.performance_mode === 'group';/);
  assert.match(board, /allSlots: isVersus \|\| isGroup, withVoices: isGroup \}/);
  assert.match(board, /stageFor\(\{ cameras: roomCameras, mode: 'group', view: group\.stage\?\.view \|\| 'conversation', orientation: show\.orientation \}\)/, 'the picture on the board is the layout viewers get');
  assert.match(board, /<GroupStage stage=\{group\.stage\} inRoom=\{groupInRoom\} live=\{live\} busy=\{group\.busy\} onPerform=\{group\.perform\} onTalk=\{group\.talk\} onSound=\{group\.setSound\} say=\{say\} \/>/);
  assert.match(board, /<GroupVoices voices=\{voices\} mySeat=\{slot\}/);
  assert.match(board, /sectionsFor\(\{ versus: isVersus \|\| isGroup \}\)/);
  const panel = read('components/artist/board/GroupStage.jsx');
  // The host's controls, each a real button a finger can hit.
  for (const id of ['group-talk', 'group-perform-${seat.slot}', 'group-sound-performer', 'group-sound-everyone', 'group-end-turn']) assert.ok(panel.includes(id), id);
  assert.match(panel, /\{host && line\.canPerform \? <button/, 'only the host is given "Put on stage"');
  assert.match(panel, /\{!host && seat\.me && seat\.onStage \? <button/, 'a guest is given only "End my turn", and only while on stage');
  assert.match(panel, /\{host \? \(\s*<div className="v-row"[^>]*>\s*<button type="button" className="v-board-choice" aria-pressed=\{stage\.sound !== 'everyone'\}/, 'only the host is given the sound switch');
  assert.ok((panel.match(/minHeight: 44/g) || []).length >= 2, 'small buttons are at least 44px');
});

test('hearing each other: the rule the finished show follows, and never your own seat', () => {
  const panel = read('components/artist/board/GroupStage.jsx');
  assert.match(panel, /p\.el\.muted = p\.slot === mySeat \|\| !soundOnAir\(\{ mode: 'group', view, slot: p\.slot, sound \}\);/);
  const room = read('lib/board/useShowRoom.js');
  assert.match(room, /if \(isPerformerIdentity\(p\.identity\)\) p\.audioTrackPublications\.forEach/, 'a paired camera has no voice');
  assert.match(room, /if \(!withVoices\) return;/, 'a solo board and a Versus board subscribe to nothing new');
});

test('a guest\'s screen: sends their camera when the host goes live, and has nothing of the host\'s', () => {
  const screen = read('components/artist/GroupGuestScreen.jsx');
  assert.match(screen, /useArtistPublish\(\{ showId, accessToken, enabled: live && !stage\?\.host \}\)/);
  assert.match(screen, /if \(live && !stage\?\.host && publish\.phase === 'idle'\) publish\.start\(\);/);
  assert.match(screen, /stageFor\(\{ cameras, mode: 'group', view: stage\?\.view \|\| 'conversation', orientation: show\?\.orientation \}\)/);
  assert.match(screen, /<GroupVoices voices=\{voices\} mySeat=\{mySeat\}/);
  for (const not of ['go-live', '/end', '/look', '/recording', '/program', '/console']) assert.ok(!screen.includes(`shows/\${showId}${not}`), `a guest's screen never calls ${not}`);
  assert.match(screen, /if \(stage\.host\) return/, 'the host is sent to the board');
  // What the guest's screen is told about the show: the few facts, never keys or the programme.
  const route = read('app/api/artist/shows/[id]/stage/route.js');
  const facts = route.match(/const showFacts = \(show\) => \(\{([^}]*)\}\);/)[1];
  assert.deepEqual(facts.split(',').map((f) => f.split(':')[0].trim()).sort(), ['actual_ended_at', 'actual_started_at', 'cancelled_at', 'duration_minutes', 'id', 'orientation', 'room_name', 'slated_at', 'title']);
  assert.match(read('app/artist/group/[id]/page.js'), /<ViewerShell variant="dark" tabs=\{false\} cookieBanner=\{false\}><GroupGuestScreen showId=\{params\.id\} \/>/);
});

test('an artist finds a show they are a guest in from their profile', () => {
  const profile = read('components/artist/OwnerProfileScreen.jsx');
  assert.match(profile, /s\.performance_mode === 'group' && s\.my_seat && s\.my_seat !== 'a' && !s\.cancelled_at/);
  assert.match(profile, /const studioHref = \(s\) => \(s\.guest \? `\/artist\/group\/\$\{s\.id\}` : `\/artist\/console\/\$\{s\.id\}`\);/);
  assert.match(profile, /next\.guest \? studioHref\(next\) : `\/artist\/kit-check\?show=\$\{next\.id\}`/, 'a guest is not sent to the host\'s Kit Check');
});
