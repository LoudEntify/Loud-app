// tests/device-feedback-1.test.mjs
// ─────────────────────────────────────────────────────────────
// The faults Korey found on a real device on 1 December, each pinned.
// ─────────────────────────────────────────────────────────────

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mergeComments, newestCommentId } from '../lib/chatMerge.js';
import { EMOJI_GROUPS, EMOJI_ALL, emojiFor, splitEmoji } from '../lib/emojiSet.js';
import { REACTION_EMOJI } from '../lib/reactions.js';
import { validatePrompt } from '../lib/showPrompts.js';
import { wantsTrack, slotOfIdentity } from '../lib/roomSubscriptions.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const code = (p) => read(p)
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

test('"When I send a message in show it appears twice": a message is added once, however it arrives', () => {
  const mine = { id: 10, author: 'Korey', body: 'hello' };
  // Shown the moment the server accepts it...
  let list = mergeComments([{ id: 9, body: 'earlier' }], mine, 100);
  let cursor = newestCommentId(9, mine);
  assert.equal(cursor, 10, 'and the next ask for newer messages starts after it');
  // ...and when a poll brings the same message back anyway, it is not added again.
  list = mergeComments(list, [mine, { id: 11, body: 'someone else' }], 100);
  assert.deepEqual(list.map((c) => c.id), [9, 10, 11]);

  // A poll that brings nothing new hands back the very same list, so the chat is not redrawn.
  assert.equal(mergeComments(list, [mine], 100), list);
  assert.equal(mergeComments(list, [], 100), list);
  // Kept to the newest N.
  assert.deepEqual(mergeComments(list, { id: 12 }, 2).map((c) => c.id), [11, 12]);
  // Rubbish is ignored, and the cursor never goes backwards.
  assert.deepEqual(mergeComments(null, [null, {}, { id: 1 }], 10).map((c) => c.id), [1]);
  assert.equal(newestCommentId(10, [{ id: 3 }, { id: 'x' }, null]), 10);
  assert.equal(newestCommentId(undefined, []), 0);

  // Every screen that shows chat uses the one rule, on both ways in.
  for (const screen of ['native/app/show/[id].js', 'native/app/artist/console/[id].js']) {
    const src = code(screen);
    assert.ok((src.match(/mergeComments\(/g) || []).length >= 2, `${screen}: on sending and on asking`);
    assert.ok((src.match(/newestCommentId\(/g) || []).length >= 2, `${screen}: the cursor moves on both`);
    assert.ok(!/\[\.\.\.(c|prev), \.\.\.[a-z.]*comments\]/.test(src), `${screen}: no bare append left`);
  }
  assert.match(code('components/artist/ConsoleScreen.jsx'), /mergeComments\(p, c\.data\.comments, 60\)/);
});

test('"Prompt button on show has not started working": it sends a kind the server knows', () => {
  // It sent 'question'. The server has only ever accepted these two.
  assert.match(validatePrompt({ kind: 'question', body: 'What next?', options: [] }), /Unknown prompt kind/);
  assert.equal(validatePrompt({ kind: 'text', body: 'What next?', options: [] }), null);
  assert.equal(validatePrompt({ kind: 'choice', body: 'Which song?', options: ['A', 'B'] }), null);
  assert.match(validatePrompt({ kind: 'choice', body: 'Which song?', options: ['A'] }), /2 to 4/);

  const console_ = code('native/app/artist/console/[id].js');
  assert.ok(!/kind: 'question'/.test(console_));
  assert.match(console_, /kind: asVote \? 'choice' : 'text'/);
  assert.match(console_, /setPromptError\(r\.data\?\.error \|\|/, 'and a refusal is shown in the server\'s own words');
  assert.match(console_, /setSheet\('vote'\)/, 'Vote has its own sheet, with answers');
  assert.ok(!/kind: 'question'/.test(code('components/artist/ConsoleScreen.jsx')));
  // A vote can have four answers, and the viewer is shown all of them.
  assert.match(code('native/app/show/[id].js'), /\(prompt\.options \|\| \[\]\)\.slice\(0, 4\)/);
});

test('"I can hear what I am singing on the artist device": no device takes sound from its own side of the stage', async () => {
  const src = code('native/src/cameraSession.js');
  assert.match(src, /this\.room\.connect\(this\.url, this\.token, \{ autoSubscribe: false \}\)/, 'nothing is taken from the room by default');
  // The rule itself.
  const main = { see: true, hear: 'others', myIdentity: 'contestant-a-1111' };
  assert.equal(wantsTrack({ ...main, kind: 'video', theirIdentity: 'camfeed-a-close-2222' }), true, 'the main device draws its cameras');
  assert.equal(wantsTrack({ ...main, kind: 'audio', theirIdentity: 'camfeed-a-close-2222' }), false, 'and hears nothing from them');
  assert.equal(wantsTrack({ ...main, kind: 'audio', theirIdentity: 'contestant-a-9999' }), false, 'nor from the same artist signed in elsewhere');
  assert.equal(wantsTrack({ ...main, kind: 'audio', theirIdentity: 'contestant-b-3333' }), true, 'only the other artist in a Versus show');
  assert.equal(wantsTrack({ ...main, kind: 'audio', theirIdentity: 'EG_egress' }), false, 'and nothing it cannot place');
  const stand = { myIdentity: 'camfeed-a-close-2222' };
  assert.equal(wantsTrack({ ...stand, kind: 'video', theirIdentity: 'contestant-a-1111' }), false, 'a camera on a stand takes no pictures');
  assert.equal(wantsTrack({ ...stand, kind: 'audio', theirIdentity: 'contestant-a-1111' }), false, 'and no sound, so it can never play the artist back to themselves');
  assert.equal(wantsTrack({ ...stand, kind: 'audio', theirIdentity: 'contestant-b-3333' }), false);
  assert.equal(wantsTrack(), false);
  assert.equal(slotOfIdentity('camfeed-b-side-1'), 'b');
  assert.equal(slotOfIdentity(null), null);
  assert.match(src, /return wantsTrack\(\{/);

  assert.match(code('native/src/ownCamera.js'), /see: true,\s*hear: 'others',/);
  assert.match(code('native/src/rehearsalRoom.js'), /see: true,/);
  const paired = code('native/src/pairedCameraController.js');
  assert.ok(!/\bsee:|\bhear:/.test(paired), 'a paired camera asks for nothing');
  assert.match(src, /await LoudCamera\.setVoiceMonitor\(false, false\)/, 'and Hear yourself is switched off when a show starts');
});

test('"When I swap to back camera it freezes": a late stop cannot take the new camera away', () => {
  const kt = read('native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera/LoudCameraXCapturer.kt');
  const stop = kt.slice(kt.indexOf('override fun stopCapture()'), kt.indexOf('private fun bind(provider'));
  const live = stop.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.ok(!/unbindAll\(\)/.test(live), 'stopping no longer unbinds every camera in the app');
  assert.match(live, /if \(mine != null\) provider\?\.unbind\(mine\)/);
  assert.match(kt, /boundUseCase = useCase/);
});

test('"Some delay in camera connecting": the camera and the room start together, and the picture does not wait for the room', () => {
  const src = code('native/src/cameraSession.js');
  const joinAt = src.indexOf('const joining = this.room.connect(');
  const cameraAt = src.indexOf('await LoudCamera.start({');
  const previewAt = src.indexOf("this.onEvent('preview', { track })");
  const waitAt = src.indexOf('await joining;');
  assert.ok(joinAt > -1 && joinAt < cameraAt && cameraAt < previewAt && previewAt < waitAt, 'join begins, camera opens, picture is offered, then the join is waited for');
  // A camera that was opened is always closed, even if it was never published.
  const stop = src.slice(src.indexOf('  async stop() {'));
  assert.match(stop, /if \(this\.track && this\.publication\) await this\.room\?\.localParticipant\?\.unpublishTrack\(this\.track\)/);
  assert.match(stop, /try \{ this\.track\?\.stop\?\.\(\); \}/);
  assert.match(code('native/src/kit/KitCanvas.js'), /if \(rehearsal\?\.preview\?\.mediaStream\) return 'live';/);
});

test('"The camera placeholder should not be black": every tile is a live picture', () => {
  const steps = code('native/src/kit/Steps.js');
  assert.ok(!/On screen/.test(steps), 'no tile is blanked for being on the big picture');
  assert.match(steps, /<OwnFeed track=\{ownTrack\} overlay/);
  assert.match(steps, /<RoomFeed camera=\{t\.camera\} overlay/);
});

test('"When I press back it takes me back to where I was coming from"', () => {
  assert.match(code('native/src/nav.js'), /if \(router\.canGoBack\(\)\) router\.back\(\);\s*else router\.replace\(fallback\);/);
  const dir = resolve(ROOT, 'native/app/settings');
  for (const f of readdirSync(dir)) {
    const src = code(`native/app/settings/${f}`);
    assert.ok(!/onBack=\{\(\) => router\.push\(/.test(src), `settings/${f}: back does not push a new screen`);
  }
  // And leaving the track step stops the track.
  const kit = code('native/app/artist/kit-check.js');
  assert.match(kit, /const onTrackStep = view === 'steps' && step\.key === 'track' && focused;/);
  assert.match(kit, /if \(wasOnTrackStep\.current && !onTrackStep && playing\.current\.state === 'playing'\) playing\.current\.toggle\(\);/);
});

test('"The chat box still has a literal send button": a smiley, the words, a paper plane, on both screens', () => {
  const box = code('native/src/chat/ChatBox.js');
  assert.match(box, /testID="chat-smiley"/);
  assert.match(box, /testID="chat-send"/);
  assert.match(box, /<PlaneGlyph tint=\{color\.porcelain\} \/>/);
  assert.match(box, /testID="chat-tab-emoji"[\s\S]*testID="chat-tab-reactions"/);
  for (const screen of ['native/app/show/[id].js', 'native/app/artist/console/[id].js']) {
    const src = code(screen);
    assert.match(src, /<ChatBox/, `${screen} uses it`);
    assert.ok(!/>Send<\/Button>/.test(src), `${screen} has no button that says Send`);
    assert.match(src, /<ChatLine [^>]*body=\{c\.body\}/, `${screen} draws chat through the shared line`);
    assert.match(code('native/src/chat/ChatLine.js'), /<EmojiText>\{body\}<\/EmojiText>/, 'which draws the emoji as pictures');
  }
});

test('Google\'s emoji: a picture for every one in the set, and the licence beside them', () => {
  assert.equal(EMOJI_GROUPS.length, 5);
  assert.ok(EMOJI_ALL.length >= 80);
  const images = read('native/src/chat/emojiImages.js');
  for (const e of EMOJI_ALL) {
    const file = `${e.code.replace(/-/g, '_')}.png`;
    assert.ok(existsSync(resolve(ROOT, 'native/assets/emoji', file)), `${e.name}: the picture is in the app`);
    assert.ok(images.includes(`'${e.code}': require('../../assets/emoji/${file}')`), `${e.name}: and is wired to its emoji`);
  }
  const licence = read('native/assets/emoji/LICENSE');
  assert.match(licence, /Noto Emoji by Google/);
  assert.match(licence, /Apache License/);
  assert.match(licence, /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/, 'the whole licence, not a mention of it');
  // Every reaction on the Reactions tab has one of the pictures.
  for (const r of REACTION_EMOJI) assert.ok(emojiFor(r), `${r} is in the set`);

  // A message is cut into words and pictures; an emoji outside the set stays a character.
  const parts = splitEmoji('go \u{1F525}\u{1F525} yes ❤ and \u{1F984}');
  assert.deepEqual(parts.map((p) => (p.emoji ? `[${p.emoji.name}]` : p.text)), ['go ', '[fire]', '[fire]', ' yes ', '[heavy black heart]', ' and \u{1F984}']);
  assert.deepEqual(splitEmoji(''), []);
  assert.deepEqual(splitEmoji('plain words'), [{ text: 'plain words' }]);
});

test('"The scheduled show does not show on the profile": both pages read again when they come to the front', () => {
  assert.match(code('native/app/(tabs)/profile.js'), /useEffect\(\(\) => \{ if \(!loading && focused\) load\(\); \}, \[loading, load, focused\]\);/);
  assert.match(code('native/app/artist/[username].js'), /useEffect\(\(\) => \{ if \(focused\) load\(\); \}, \[load, focused\]\);/);
});

test('"The additional device should open the app": the code is not spent before the app is offered', () => {
  const web = code('components/CamPair.jsx');
  const offer = web.indexOf('if (codeFromLink && !stored && isHandheld()) {');
  const spend = web.indexOf('const ok = await redeem(codeFromLink);', offer);
  assert.ok(offer > -1 && spend > offer, 'on a phone the app is offered first');
  assert.match(web.slice(offer, spend), /setOfferApp\(true\);[\s\S]*return;/);
  assert.match(web, /loudentify:\/\/camera\?code=\$\{encodeURIComponent\(code\)\}/);
  assert.match(web, /data-testid="cam-use-browser"/, 'the browser is still there, with the warning');
  assert.match(web, /lower quality/);
  assert.match(read('native/app.json'), /"scheme": "loudentify"/);
  const app = code('native/app/camera.js');
  assert.match(app, /const \{ code: linkedCode \} = useLocalSearchParams\(\);/);
  assert.match(app, /pairedCamera\.join\(String\(linkedCode\)\);/);
});

test('"Let there be only one welcome screen": the system launch screen shows no picture', () => {
  const app = JSON.parse(read('native/app.json'));
  const splash = (app.expo.plugins || []).find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];
  assert.equal(splash.image, './assets/splash-blank.png');
  assert.equal(splash.backgroundColor, '#011627', 'the same ink the welcome screen starts from');
  assert.ok(existsSync(resolve(ROOT, 'native/assets/splash-blank.png')));
});
