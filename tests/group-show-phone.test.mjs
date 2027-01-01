// Group shows, piece 5: the phone app (docs/GROUP_SHOW.md).
// Korey, 30 Dec: "Also Build the Mobile multi artist module."
//
// The phone uses the same rules and the same words as the website
// (lib/pipeline/groupShow.js, lib/board/groupStageWords.js) and the same
// server routes. What is the phone's own is checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { soundOnAir } from '../lib/pipeline/groupShow.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('booking on the phone: Group where the server offers it, the invited as usernames', () => {
  const s = read('native/app/artist/schedule.js');
  assert.match(s, /setGroupOffered\(Boolean\(r\.ok && r\.data\?\.offers\?\.group\)\)/);
  assert.match(s, /\.\.\.\(groupOffered \? \[\{ key: 'group', label: 'Group' \}\] : \[\]\)/);
  assert.match(s, /form\.mode === 'group' \? form\.invitees\.split\(\/\[\\s,\]\+\/\)\.filter\(Boolean\) : undefined/);
  assert.match(s, /validateBooking\(\{ \.\.\.form, invitees, startAt \}/, 'the same rules as the server, before it is sent');
  assert.match(s, /error=\{errors\.invitees \|\| errors\.mode\}/);
});

test('an invite can be opened on the phone, and a group invite leads to the guest\'s own screen', () => {
  const inbox = read('native/app/inbox.js');
  assert.match(inbox, /if \(invite\) return `\/artist\/invite\/\$\{invite\[1\]\}`;/);
  assert.ok(fs.existsSync(path.join(root, 'native/app/artist/invite/[token].js')));
  assert.ok(fs.existsSync(path.join(root, 'native/app/artist/group/[id].js')));
  const screen = read('native/app/artist/invite/[token].js');
  assert.match(screen, /api\('\/api\/artist\/invite\/accept', \{ method: 'POST', accessToken, body: \{ token: String\(token\) \} \}\)/);
  assert.match(screen, /router\.replace\(group \? `\/artist\/group\/\$\{invite\.showId\}` : `\/artist\/console\/\$\{invite\.showId\}`\)/);
  assert.match(screen, /const accepted = done \|\| \(group && invite\.alreadyClaimed\);/, 'opened again after accepting, it still leads there');
  assert.match(screen, /<Skeleton height=\{36\} \/>/, 'never a blank screen while it loads');
  assert.match(screen, /title="We could not open this invite" body=\{error\}/, 'an error says what happened and where to go');
});

test('the phone draws a group show with the one layout rule, every picture whole, over navy', () => {
  const stage = read('native/src/ui/Stage.js');
  assert.match(stage, /stageFor\(\{ cameras, mode: 'group', view, orientation \}\)/);
  const ps = read('native/src/player/ProgramStage.js');
  assert.match(ps, /const wholeRole = \(role\) => GROUP_ROLES\.includes\(role\);/);
  assert.match(ps, /fit=\{corner \? 'cover' : wholeRole\(L\.role\) \? 'contain' : fit\}/);
  assert.match(ps, /fit=\{L && wholeRole\(L\.role\) \? 'contain' : L && !corner \? fit : 'cover'\}/);
  assert.match(ps, /\{groupShow \? <View pointerEvents="none" style=\{\{ position: 'absolute', left: 0, top: 0, width, height, zIndex: 1, backgroundColor: GROUP_BAR_COLOUR \}\} \/> : null\}/, 'a camera off air cannot show through the bars');
  // The guest's screen draws it in the show's own shape, so what is seen is what goes out.
  const guest = read('native/app/artist/group/[id].js');
  assert.match(guest, /aspectRatio: landscape \? 16 \/ 9 : 9 \/ 16/);
  assert.match(guest, /<Stage room=\{liveRoom\} group view=\{stage\.view\} orientation=\{orientation\}/);
});

test('who the phone hears: the rule the finished show follows, applied to what it fetches, never its own seat', () => {
  const v = read('native/src/group/voices.js');
  assert.match(v, /if \(!slot \|\| slot === mySeat\) return false;\s*return soundOnAir\(\{ mode: 'group', view, slot, sound \}\);/);
  assert.match(v, /if \(!isPerformerIdentity\(p\.identity\)\) return;/, 'a paired camera has no voice');
  assert.match(v, /if \(pub\.isSubscribed !== want\) pub\.setSubscribed\?\.\(want\);/);
  // The rule itself, as the phone will apply it for seat b.
  const hears = (slot, view, sound) => slot !== 'b' && soundOnAir({ mode: 'group', view, slot, sound });
  assert.deepEqual(['a', 'b', 'c'].map((s) => hears(s, 'conversation', 'everyone')), [true, false, true]);
  assert.deepEqual(['a', 'b', 'c'].map((s) => hears(s, 'c_performing', 'performer')), [false, false, true]);
  assert.deepEqual(['a', 'b', 'c'].map((s) => hears(s, 'c_performing', 'everyone')), [true, false, true]);
  assert.deepEqual(['a', 'c'].map((s) => hears(s, 'b_performing', 'performer')), [false, false], 'while this phone performs it hears nobody');
});

test('a guest\'s phone: its camera goes in when the host is live, and it has nothing of the host\'s', () => {
  const guest = read('native/app/artist/group/[id].js');
  assert.match(guest, /useOwnCamera\(\{ showId: id, accessToken, enabled: Boolean\(accessToken && live && stage && !stage\.host\), orientation \}\)/);
  assert.match(guest, /useGroupVoices\(liveRoom, \{ enabled: live, mySeat: stage\?\.mySeat \|\| null/);
  for (const not of ['go-live', '/end', '/look', '/recording', '/program', '/console`', '/tick']) assert.ok(!guest.includes(`shows/\${id}${not}`), `a guest's screen never calls ${not}`);
  assert.match(guest, /if \(stage\.host\) \{\s*return <Screen dark>/, 'the host is sent to the studio');
  assert.match(guest, /useKeepAwake\(\);/, 'the screen stays on for the show');
  for (const id of ['group-waiting', 'group-over', 'group-camera-status', 'group-on-air']) assert.ok(guest.includes(`testID="${id}"`), id);
  const panel = read('native/src/group/GroupStagePanel.js');
  assert.match(panel, /\{host && line\.canPerform \? <Button kind="quietDark" size="medium"/, 'only the host is given Put on stage, 44 high');
  assert.match(panel, /\{!host && seat\.me && seat\.onStage \? <Button kind="quietDark" size="medium"/, 'a guest is given End my turn only while on stage');
  assert.match(panel, /from '@loud\/lib\/board\/groupStageWords\.js'/, 'the same words as the website');
  assert.ok(!/size="(small|chip|tiny)"/.test(panel), 'no control under 44 high');
});

test('the host\'s phone: a Stage sheet in the studio, and everything solo-only stays off', () => {
  const c = read('native/app/artist/console/[id].js');
  assert.match(c, /const group = show\?\.performance_mode === 'group';\s*const versus = show\?\.performance_mode === 'versus' \|\| group;/);
  assert.match(c, /\{group \? <Action tone="violet" label="Stage" onPress=\{\(\) => setSheet\('stage'\)\} testID="console-stage">/);
  assert.match(c, /<GroupStagePanel stage=\{groupStage\.stage\} inRoom=\{groupInRoom\} live=\{live\} busy=\{groupStage\.busy\} onPerform=\{groupStage\.perform\} onTalk=\{groupStage\.talk\} onSound=\{groupStage\.setSound\} say=\{setStageNotice\} \/>/);
  assert.match(c, /<Stage room=\{room\} cut=\{cut\} versus=\{versus && !group\} group=\{group\} view=\{groupStage\.stage\?\.view \|\| 'conversation'\}/);
  assert.match(c, /useGroupVoices\(room, \{ enabled: group, mySeat: data\?\.slot \|\| 'a'/);
  // The stage hook reads the room's own note, which arrives before the next poll.
  const hook = read('native/src/group/useGroupStage.js');
  assert.match(hook, /room\.on\('roomMetadataChanged', read\);/);
  assert.match(hook, /const view = note\?\.versusView \|\| stage\?\.view \|\| 'conversation';/);
});
