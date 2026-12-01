// tests/audio-tracks.test.mjs
// ─────────────────────────────────────────────────────────────
// Cueing a backing track: the transport and the identity rule.
//
// The identity rule is the one that matters. A cue sheet is a list of
// times, and times only mean anything against one recording — a
// different mix of the same song, one bar longer at the top, moves every
// cue in the set. So the rule refuses rather than warns, and it refuses
// the unknown case too.
// ─────────────────────────────────────────────────────────────

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  newTransport, loadTrack, unloadTrack, togglePlay, seekTo, reportPosition,
  setVolume, canDropCue, playheadMs, balanceGains, describeTransport,
  trackIdentityOk, describeIdentity, formatClock, formatCueTime,
  TRACK_DEFAULTS, NUDGE_STEPS_MS, TRANSPORT_STATES,
  followStep, MIX_FOLLOW, MONITOR_GAIN, MAX_TRACK_SECONDS,
} from '../lib/audio/tracks.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const loaded = (durationS = 180, positionS = 0) => loadTrack(newTransport(), { trackId: 't1', durationS, positionS });

test('a loaded track arrives paused, never playing', () => {
  // The pilot's behaviour, and the reason is stronger on a phone: the
  // track will be mixed into the published audio, so a track that began
  // on load would go out.
  const t = loaded();
  assert.equal(t.state, 'paused');
  assert.equal(t.trackId, 't1');
  assert.equal(t.positionS, 0);
  assert.ok(TRANSPORT_STATES.includes(t.state));

  // Loading at an offset keeps the offset, still paused.
  assert.equal(loadTrack(newTransport(), { trackId: 't1', durationS: 180, positionS: 42 }).state, 'paused');
  assert.equal(loadTrack(newTransport(), { trackId: 't1', durationS: 180, positionS: 42 }).positionS, 42);
  // And an offset past the end is clamped rather than accepted.
  assert.equal(loadTrack(newTransport(), { trackId: 't1', durationS: 180, positionS: 9999 }).positionS, 180);
});

test('an empty transport cannot play, and nothing about it can be nudged into playing', () => {
  const empty = newTransport();
  assert.equal(empty.state, 'empty');
  assert.equal(togglePlay(empty).state, 'empty');
  assert.equal(seekTo(empty, 30).state, 'empty');
  assert.equal(reportPosition(empty, 30).state, 'empty');
  assert.equal(canDropCue(empty), false);
});

test('play, pause, and a finished track plays from the start', () => {
  let t = loaded();
  t = togglePlay(t);
  assert.equal(t.state, 'playing');
  t = togglePlay(t);
  assert.equal(t.state, 'paused');

  // Reaching the end is 'ended', not 'paused': to a cue sheet those are
  // different, because one has more cues coming and the other does not.
  t = reportPosition(togglePlay(t), 180);
  assert.equal(t.state, 'ended');
  assert.equal(t.positionS, 180);

  // Pressing play on a finished track is what an artist means by "again".
  t = togglePlay(t);
  assert.equal(t.state, 'playing');
  assert.equal(t.positionS, 0);
});

test('seeking moves the playhead and does not start or stop playback', () => {
  let t = loaded();
  t = seekTo(t, 90);
  assert.equal(t.positionS, 90);
  assert.equal(t.state, 'paused', 'a seek while paused stays paused');

  t = seekTo(togglePlay(t), 30);
  assert.equal(t.state, 'playing', 'and a seek while playing keeps playing');
  assert.equal(t.positionS, 30);

  // Clamped at both ends.
  assert.equal(seekTo(t, -50).positionS, 0);
  assert.equal(seekTo(t, 9999).positionS, 180);

  // Seeking back from the end makes it playable again rather than
  // leaving it 'ended' with the playhead somewhere in the middle.
  const finished = reportPosition(loaded(), 180);
  assert.equal(finished.state, 'ended');
  assert.equal(seekTo(finished, 10).state, 'paused');
});

test('a cue can be dropped paused or playing, and its time is the playhead', () => {
  const paused = seekTo(loaded(), 65.4);
  assert.equal(canDropCue(paused), true);
  assert.equal(playheadMs(paused), 65400);
  assert.equal(canDropCue(togglePlay(paused)), true);
  assert.equal(playheadMs(newTransport()), 0);
});

test('the balance never silences the voice', () => {
  // One slider, two gains. An artist pushing the balance to the track
  // end is asking for more track, not for their voice to disappear —
  // and on a live broadcast that distinction is the whole show.
  for (const v of [0, 0.3, TRACK_DEFAULTS.volume, 1]) {
    const g = balanceGains(v);
    assert.equal(g.voiceGain, 1, `voice stays at unity at volume ${v}`);
    assert.equal(g.trackGain, v);
  }
  assert.equal(balanceGains(5).trackGain, 1, 'clamped');
  assert.equal(balanceGains(-1).trackGain, 0);
  assert.equal(balanceGains(undefined).trackGain, TRACK_DEFAULTS.volume);

  // Volume survives unloading: it is the artist's preference, not a
  // property of the file.
  const t = setVolume(loaded(), 0.4);
  assert.equal(unloadTrack(t).volume, 0.4);
  assert.equal(unloadTrack(t).state, 'empty');
  assert.equal(unloadTrack(t).trackId, null);
});

test('a file that is not the one the cue sheet was written against is refused', () => {
  assert.deepEqual(trackIdentityOk({ rowHash: 'abc', fileHash: 'abc' }), { ok: true, reason: null });

  const mismatch = trackIdentityOk({ rowHash: 'abc', fileHash: 'def' });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.reason, 'mismatch');
  assert.match(describeIdentity(mismatch), /wrong places/);

  // The unknown case is refused too: no hash on either side is not
  // evidence that they match, and a cue sheet silently landing in the
  // wrong places is worse than a refusal an artist can act on.
  for (const args of [{ rowHash: 'abc' }, { fileHash: 'abc' }, {}, undefined]) {
    const r = trackIdentityOk(args);
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unverified');
    assert.ok(describeIdentity(r).length > 0);
  }
  assert.equal(describeIdentity({ ok: true }), null, 'a good file says nothing');
});

test('one time formatter each, and they agree about padding', () => {
  // Both of these lived in a panel each and disagreed: a cue at 1:05.00
  // read as 1:5.00 in one of them.
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(5), '0:05');
  assert.equal(formatClock(65), '1:05');
  assert.equal(formatClock(3600), '60:00');
  assert.equal(formatClock(-5), '0:00');
  assert.equal(formatClock('nonsense'), '0:00');

  assert.equal(formatCueTime(0), '0:00.00');
  assert.equal(formatCueTime(65000), '1:05.00', 'the padding bug, pinned');
  assert.equal(formatCueTime(5430), '0:05.43');
  assert.equal(formatCueTime(-1), '0:00.00');
  assert.equal(formatCueTime(undefined), '0:00.00');

  assert.deepEqual([...NUDGE_STEPS_MS], [-1000, -100, 100, 1000]);
});

test('the transport line says which of the four states it is in', () => {
  assert.match(describeTransport(newTransport()), /No track/);
  assert.match(describeTransport(loaded()), /^Ready/);
  assert.match(describeTransport(togglePlay(loaded())), /^Playing/);
  assert.match(describeTransport(reportPosition(loaded(), 180)), /^Finished/);
  assert.match(describeTransport(seekTo(loaded(), 65)), /1:05 \/ 3:00/);
});

test('every step returns a new frozen state, so a screen cannot mutate the transport', () => {
  const t = loaded();
  assert.ok(Object.isFrozen(t));
  const played = togglePlay(t);
  assert.notEqual(played, t, 'a step is a new object');
  assert.equal(t.state, 'paused', 'and the old one is untouched');
  assert.ok(Object.isFrozen(played));
});

test('lib/audio/tracks.js names no platform', () => {
  const src = readFileSync(resolve(ROOT, 'lib/audio/tracks.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const word of ['AudioContext', 'Audio(', 'react', 'expo-', 'window.', 'document.', 'livekit']) {
    assert.ok(!src.toLowerCase().includes(word.toLowerCase()), `it names ${word}`);
  }
  assert.ok(!/from\s+'/.test(src), 'it imports nothing');
});

// ── Mixing a track into what goes out (step 2b) ──────────────────

const { TRACK_NEEDS_HEADPHONES, trackPlaybackAllowed, resampleRatio,
        trackSamplesFor, driftMsOver, nativeTrackConfig } = await import('../lib/audio/tracks.js');

test('cueing a track on a phone requires headphones, and that is a rule not a preference', () => {
  assert.equal(TRACK_NEEDS_HEADPHONES, true);

  // Through the speaker the microphone hears the track too, so it goes
  // out twice a few milliseconds apart — a comb filter on the whole
  // show, not a quality niggle.
  const none = trackPlaybackAllowed({ headphones: null });
  assert.equal(none.ok, false);
  assert.match(none.reason, /goes out twice/);

  const wired = trackPlaybackAllowed({ headphones: 'wired' });
  assert.equal(wired.ok, true);
  assert.equal(wired.warn, null);

  // Bluetooth is allowed but warned about: it puts the artist behind
  // their own track, which is what the delay check corrects.
  const bt = trackPlaybackAllowed({ headphones: 'bluetooth' });
  assert.equal(bt.ok, true);
  assert.match(bt.warn, /behind your own track/);

  assert.equal(trackPlaybackAllowed().ok, false, 'unknown is not permission');
});

test('the resample ratio is the thing that must not be wrong', () => {
  // A phone captures at 48k; a downloaded track is usually 44.1k.
  const ratio = resampleRatio(44100, 48000);
  assert.ok(Math.abs(ratio - 0.91875) < 1e-9);
  assert.equal(resampleRatio(48000, 48000), 1);
  assert.ok(resampleRatio(96000, 48000) === 2);

  // Nonsense is 1 rather than 0 or NaN: a ratio of 0 would freeze the
  // track and a NaN would silence it, and both would look like a broken
  // player rather than a bad number.
  for (const bad of [[0, 48000], [44100, 0], [NaN, 48000], ['x', 'y'], [undefined, undefined]]) {
    assert.equal(resampleRatio(...bad), 1);
  }

  // Why it matters, as a number rather than an argument. A 44.1k file
  // played as if it were 48k is consumed 8.8% too fast, so a five-minute
  // song finishes about 24 seconds early — and nobody hears four bars of
  // it as wrong pitch, so it is found at the end of the song rather than
  // the start.
  assert.ok(Math.abs(driftMsOver(300, ratio) - 24375) < 50, 'about 24s over five minutes');
  assert.ok(Math.abs((300 - 300 * ratio) - 24.4) < 0.1, 'and that is what 8.8% of five minutes is');
  assert.equal(driftMsOver(300, 1), 0);

  // And the per-frame consumption follows the ratio.
  assert.equal(trackSamplesFor(480, 1), 480);
  assert.equal(trackSamplesFor(480, 0.91875), 441);
  assert.equal(trackSamplesFor(0, 0.91875), 0);
  assert.equal(trackSamplesFor(-10, 1), 0, 'never negative');
});

test('the native mixer is handed the ratio and both gains, and computes neither', () => {
  const t = setVolume(togglePlay(loaded(200)), 0.6);
  const c = nativeTrackConfig({ transport: t, fileRate: 44100, captureRate: 48000 });

  assert.equal(c.playing, true);
  assert.equal(c.trackGain, 0.6);
  assert.equal(c.voiceGain, 1, 'the voice is never attenuated by the balance');
  assert.ok(Math.abs(c.ratio - 0.91875) < 1e-9);
  assert.equal(c.captureRate, 48000);
  assert.equal(c.fileRate, 44100);

  // A paused transport says so, so the mixer adds silence rather than
  // the native side deciding what paused means.
  assert.equal(nativeTrackConfig({ transport: loaded(200), fileRate: 44100, captureRate: 48000 }).playing, false);
  // And no transport at all is an empty one rather than a crash.
  assert.equal(nativeTrackConfig({ fileRate: 44100, captureRate: 48000 }).playing, false);
});

test('the phone plays the track to the artist and mixes it to viewers from that playout\'s own playhead', () => {
  const ROOT_KT = 'native/modules/loud-camera/android/src/main/java/app/loudentify/loudcamera';
  const codeOf = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

  const track = codeOf(`${ROOT_KT}/LoudBackingTrack.kt`);
  const playout = codeOf(`${ROOT_KT}/LoudPlayout.kt`);

  // Until 30 November the track was mixed into the broadcast and played
  // to nobody: the artist could not hear what they were singing to, and
  // outside a show nothing advanced at all. It is now played out, and
  // that playout is the clock.
  assert.match(track, /private val playout = LoudPlayout\(\)/);
  assert.match(playout, /AudioTrack\.MODE_STREAM/);
  assert.match(playout, /playbackHeadPosition/, 'the playhead is the audio system\'s own count of what has been played');
  assert.match(track, /playout\.headSample\(\)/, 'and the mix reads it');

  // The broadcast copy follows that playhead with followStep's
  // arithmetic, and every number in it arrives in the config.
  assert.match(track, /val resync = \(c\.resyncMs \/ 1000f\) \* rate/);
  assert.match(track, /if \(!followSynced \|\| abs\(head - est\) > resync\) est = head/);
  assert.match(track, /else if \(head > est\) est = head/);
  assert.match(track, /val step = ratio \* \(1\.0 - c\.leak\)/);
  assert.match(track, /var pos = est - \(c\.delayMs \/ 1000\.0\) \* rate/, 'one headphone delay behind what the artist hears');

  // The ratio is the two rates as they actually are: the decoder's
  // output rate over the rate of the frames being captured. The number
  // JavaScript sends is the fallback for a callback that cannot say.
  assert.match(track, /val ratio = if \(captureRate > 0\) rate\.toDouble\(\) \/ captureRate else c\.ratio\.toDouble\(\)/);

  // Linear interpolation, on a fractional position.
  assert.match(track, /p\[idx\] \* \(1f - frac\) \+ p\[idx \+ 1\] \* frac/);

  // A whole song is held as 16-bit samples, not floats: half the memory.
  assert.match(track, /ShortArray/);
  assert.ok(!/FloatArray\(.*frames|var pcm: FloatArray/.test(track));

  // A track that played to its end can be played again. `finished` was
  // left set by a stop, so a finished track reported its end for ever.
  const stop = playout.slice(playout.indexOf('private fun stopLocked'));
  assert.match(stop.slice(0, stop.indexOf('private fun feed')), /finished = false/);
  // And an output that fails stops being "running", with its position kept.
  assert.match(playout, /failedAt = headSample\(\)\.toLong\(\)/);

  // The broadcast finishes the song's last moment after the monitor has.
  assert.match(track, /if \(followSynced && \(tailOpen \|\| playout\.hasFinished\(\)\)\) head = followEst/);

  // Decoding never happens on the audio thread, and the decoder's own
  // output rate wins over the container's.
  assert.match(track, /INFO_OUTPUT_FORMAT_CHANGED/);
  const mod = codeOf(`${ROOT_KT}/LoudCameraModule.kt`);
  assert.match(mod, /io\.execute \{/, 'the decode runs on its own thread');
  assert.match(mod, /newSingleThreadExecutor/);
  // A track cued before the chain exists is attached when it is made.
  assert.match(mod, /backingTrack\?\.let \{ t -> if \(t\.isLoaded\(\)\) it\.setBackingTrack\(t\) \}/);

  // The track joins the signal AFTER the vocal chain's crossfade: a
  // mastered recording does not want a vocal compressor over it, and
  // the pilot's graph does not give it one.
  const chain = codeOf(`${ROOT_KT}/LoudVocalChain.kt`);
  const crossfade = chain.indexOf('processedGain + trimmed');
  const mix = chain.indexOf('track.mixInto');
  assert.ok(crossfade > 0 && mix > crossfade, 'the track is mixed after the crossfade, not through the chain');
});

test('the broadcast mix follows a playhead that only moves in steps, and stays within a few milliseconds of it', () => {
  // Android reports the playhead in jumps of a buffer at a time and
  // never ahead of the truth. A mix that simply read it would repeat
  // and skip audio at every jump. followStep free-runs at the nominal
  // rate, is pushed up to the playhead when the playhead is ahead, and
  // leaks very slightly so that it is always the one being pushed.
  const rate = 44100;
  const capture = 48000;
  const ratio = rate / capture;
  const frame = 480;                       // 10 ms of captured audio

  const run = ({ stepSamples, ppm = 0, seconds = 20, seekAt = null }) => {
    let state = null;
    let truth = 0;                         // what the monitor has really played
    let worst = 0; let sum = 0; let n = 0;
    const perFrame = frame * ratio * (1 + ppm / 1e6);
    for (let f = 0; f < seconds * 100; f += 1) {
      if (seekAt != null && f === seekAt) truth += rate * 30;
      const head = Math.floor(truth / stepSamples) * stepSamples;   // stepped, never ahead
      const out = followStep(state, { head, ratio, count: frame, rate });
      state = out;
      if (f > 100 && !(seekAt != null && f >= seekAt && f < seekAt + 5)) {
        const err = Math.abs(out.start - truth) / rate * 1000;
        worst = Math.max(worst, err); sum += err; n += 1;
      }
      truth += perFrame;
    }
    return { worst, mean: sum / n };
  };

  for (const stepSamples of [441, 882, 1764, 3528]) {      // 10, 20, 40, 80 ms steps
    for (const ppm of [-200, 0, 200]) {
      const r = run({ stepSamples, ppm });
      const stepMs = (stepSamples / rate) * 1000;
      // Never further out than one step of the playhead itself plus a
      // little: the follower cannot know more than it is told.
      assert.ok(r.worst <= stepMs + 3, `step ${stepMs.toFixed(0)} ms, ${ppm} ppm: worst ${r.worst.toFixed(2)} ms`);
    }
  }
  // A seek is followed at once rather than chased.
  const seek = run({ stepSamples: 882, seekAt: 600 });
  assert.ok(seek.worst <= 23, `after a seek: worst ${seek.worst.toFixed(2)} ms`);
});

test('the follower starts on the playhead, resyncs on a jump, and is silent with no playhead', () => {
  const first = followStep(null, { head: 1000, ratio: 1, count: 480, rate: 48000 });
  assert.equal(first.start, 1000);
  assert.equal(first.synced, true);
  assert.ok(first.est > 1000 && first.est < 1480, 'it advances by slightly less than it consumed: the leak');

  // Behind the estimate by less than the resync distance: left alone.
  const held = followStep(first, { head: 1000, ratio: 1, count: 480, rate: 48000 });
  assert.equal(held.start, first.est);
  // Ahead of the estimate: pushed up to it.
  const pushed = followStep(first, { head: 2000, ratio: 1, count: 480, rate: 48000 });
  assert.equal(pushed.start, 2000);
  // Far behind (a seek backwards): a hard resync, not a slow drift down.
  const back = followStep({ ...first, est: 500000 }, { head: 100, ratio: 1, count: 480, rate: 48000 });
  assert.equal(back.start, 100);

  // The headphone delay is taken off where the mix reads from.
  const delayed = followStep(null, { head: 48000, delaySamples: 4800, ratio: 1, count: 480, rate: 48000 });
  assert.equal(delayed.start, 43200);

  // No playhead: nothing is playing, and the next start is a fresh lock.
  const none = followStep(first, { head: -1, ratio: 1, count: 480, rate: 48000 });
  assert.deepEqual([none.playing, none.synced, none.step], [false, false, 0]);

  assert.equal(MIX_FOLLOW.resyncMs, 80);
  assert.ok(MIX_FOLLOW.leak > 0 && MIX_FOLLOW.leak < 0.002, 'a leak small enough not to be heard as pitch');
  assert.ok(Object.isFrozen(MIX_FOLLOW));
});

test('the mixer is told the headphone delay and the follower numbers, and a bad delay is no delay', () => {
  const playing = { ...loaded(200), state: 'playing' };
  const c = nativeTrackConfig({ transport: playing, fileRate: 44100, captureRate: 48000, delayMs: 86 });
  assert.equal(c.delayMs, 86);
  assert.equal(c.resyncMs, MIX_FOLLOW.resyncMs);
  assert.equal(c.leak, MIX_FOLLOW.leak);
  assert.equal(c.monitorGain, MONITOR_GAIN);
  assert.equal(c.playing, true);

  for (const bad of [undefined, null, NaN, -5, 'abc']) {
    assert.equal(nativeTrackConfig({ transport: playing, fileRate: 44100, captureRate: 48000, delayMs: bad }).delayMs, 0);
  }
  // Twelve minutes is the longest track a phone is asked to hold.
  assert.equal(MAX_TRACK_SECONDS, 720);
});

test('the phone orchestration holds no rules of its own', () => {
  const strip = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  // The work is in the controller, and every rule it applies is one it
  // was handed: it imports nothing, so it cannot have one of its own.
  const controller = strip('native/src/trackController.js');
  assert.ok(!/^import /m.test(controller), 'the controller imports nothing');
  assert.match(controller, /rules\.nativeTrackConfig\(/);
  assert.match(controller, /rules\.trackIdentityOk\(/, 'the identity rule is the shared one');
  assert.match(controller, /rules\.trackPlaybackAllowed\(/, 'and so is the headphone rule');
  // The native mixer owns the playhead, because it is the thing
  // consuming samples. A transport counting time itself would drift
  // against the audio exactly as a wrong resample ratio would.
  assert.match(controller, /rules\.reportPosition\(t, s\.positionSeconds\)/);

  // And the rules it is handed are the shared module's, by name.
  const js = strip('native/src/backingTrack.js');
  assert.match(js, /from '@loud\/lib\/audio\/tracks\.js'/);
  assert.match(js, /rules: \{\s*newTransport, loadTrack, unloadTrack, togglePlay, seekTo, reportPosition,\s*setVolume, nativeTrackConfig, trackIdentityOk, describeIdentity, trackPlaybackAllowed,\s*\}/);
  assert.ok(!/0\.91875|44100/.test(js + controller), 'no rates written into the delivery layer');
});

test('the console drives the shared transport rather than its own', () => {
  const console_ = readFileSync(resolve(ROOT, 'native/app/artist/console/[id].js'), 'utf8');

  // The hook, and the shared describing — so the phone and the website
  // name the same four transport states identically.
  assert.match(console_, /useBackingTrack\(\)/);
  assert.match(console_, /describeTransport\(backing\.transport\)/);

  // Play/pause goes through the transport, never straight at the mixer:
  // the transport is what the screen and the native side agree on, and
  // a screen poking the mixer would make them disagree.
  assert.match(console_, /onPress=\{backing\.togglePlay\}/);
  assert.ok(
    !/setBackingTrack\(/.test(console_),
    'the console must not configure the mixer directly',
  );

  // The playhead drawn is the transport's, which is read back FROM the
  // mixer rather than counted on screen, and it is drawn by the shared
  // readout so the console itself does not redraw as it moves
  // (tests/track-controller.test.mjs counts that).
  assert.match(console_, /<TrackReadout dark cueHint/);

  // And the headphone rule is stated where an artist meets it, in the
  // words of the reason rather than as an instruction to obey.
  assert.match(console_, /goes out twice/);
});

test('the transport outlives the screen, which is the bug the web had already fixed', async () => {
  // #58 and #62 held the transport in React state inside the hook. The
  // samples live in the native module and survive any unmount, so
  // closing the console left a track PLAYING into the broadcast while
  // the screen's transport read "no track loaded" — and reopening it
  // showed a stopped transport over audible audio.
  //
  // components/BackingTrackPanel.jsx had this exact bug and its header
  // records the fix. I read that comment while lifting these rules into
  // lib/audio/tracks.js and still put the phone's copy in a hook.
  const host = await import('../native/src/backingTrackHost.js');
  const { newTransport: fresh, loadTrack: load, togglePlay: play } = await import('../lib/audio/tracks.js');

  host.resetBackingTrackHost();
  // The host starts holding NO transport rather than its own idea of an
  // empty one: it imports nothing, so there is exactly one definition
  // of "no track loaded" and it lives in lib/audio/tracks.js.
  assert.equal(host.getBackingTrackHost().transport, null);

  // A "screen" loads and plays.
  host.setTransport(load(fresh(), { trackId: 't1', durationS: 200 }));
  host.setLoadedTrack({ trackId: 't1', fileRate: 44100 });
  host.setTransport(play);
  assert.equal(host.getBackingTrackHost().transport.state, 'playing');

  // That "screen" goes away. Nothing unmounts the host, so a second
  // screen sees the same playing track rather than an empty transport.
  assert.equal(host.getBackingTrackHost().transport.state, 'playing');
  assert.equal(host.getBackingTrackHost().trackId, 't1');
  assert.equal(host.getBackingTrackHost().fileRate, 44100);

  // Subscribers are told, and the version moves, so a view re-renders
  // without deep-comparing — the same mechanism as lib/audioHost.js.
  let told = 0;
  const stop = host.subscribeBackingTrack(() => { told += 1; });
  const before = host.getBackingTrackVersion();
  host.setTransport((t) => play(t));
  assert.equal(told, 1);
  assert.ok(host.getBackingTrackVersion() > before);

  // A thrown subscriber must never break audio.
  const stopBad = host.subscribeBackingTrack(() => { throw new Error('bad view'); });
  host.setTransport((t) => play(t));
  stopBad(); stop();

  host.resetBackingTrackHost();
  assert.equal(host.getBackingTrackHost().transport, null, 'reset clears it, for sign-out');
});

test('the hook is a view of the host rather than an owner of the transport', () => {
  const hook = readFileSync(resolve(ROOT, 'native/src/backingTrack.js'), 'utf8');
  assert.match(hook, /useSyncExternalStore\(subscribeBackingTrack/, 'it subscribes');
  assert.ok(
    !/useState\(newTransport/.test(hook),
    'and never holds the transport in component state',
  );
  assert.ok(!/useRef/.test(hook), 'nor the file rate in a ref that dies with the screen');
});

test('the studio cues a track with the hash from its row, and can play it before a show', () => {
  const code = (p) => readFileSync(resolve(ROOT, p), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const studio = code('native/app/settings/studio.js');

  // The options sheet holds { id, kind, title }. The cue used to read
  // `item.sha256` from it, which was never there, so the identity check
  // saw no hash and refused every track. (The fetch itself, and what it
  // does with a wrong or missing hash, runs in tests/track-fetch.test.mjs.)
  const cue = studio.slice(studio.indexOf('async function cueTrack'), studio.indexOf('async function remove'));
  assert.match(cue, /const row = \(lib\?\.tracks \|\| \[\]\)\.find\(\(t\) => t\.id === item\.id\)/);
  assert.match(cue, /rowHash: row\.sha256/);
  assert.ok(!/item\.sha256/.test(cue), 'the hash is never read from the sheet\'s item');
  // A failed load shows the reason load() returned, not the hook's
  // state from the render before.
  assert.match(cue, /setCueError\(loaded\.error \|\|/);
  assert.ok(!/setCueError\(backing\.error/.test(cue));

  // A cued track can be heard here, without a live show.
  assert.match(studio, /<CuedTrack/);
  assert.match(studio, /testID="cued-play"/);
  assert.match(studio, /backing\.reach\.onAir/, 'and it says whether viewers can hear it, read from the phone');

  // What load, play-from-the-end and the delay actually do is run in
  // tests/track-controller.test.mjs. Here: that the phone is given the
  // longest track it may hold.
  const hook = code('native/src/backingTrack.js');
  assert.match(hook, /maxSeconds: MAX_TRACK_SECONDS/);
  assert.match(code('native/src/trackController.js'), /native\.loadBackingTrack\(path, maxSeconds\)/);
});

test('the studio asks about headphones rather than guessing, and only for tracks', () => {
  const studio = readFileSync(resolve(ROOT, 'native/app/settings/studio.js'), 'utf8');

  // The capturer reports no audio routes, so this is the artist's own
  // answer — the same way Kit Check asks it, for the same reason.
  assert.match(studio, /cueTrack\(options, 'wired'\)/);
  assert.match(studio, /cueTrack\(options, 'bluetooth'\)/);
  assert.ok(!/headphones: *(true|'unknown')/.test(studio), 'never assumed');

  // The reason is given, not the rule.
  assert.match(studio, /go out twice/);

  // A cue sheet or a set list is not something the mixer can play.
  assert.match(studio, /options\.kind === 'tracks' \? \(/);

  // And the transport it reads is the host's, so leaving this screen
  // does not unload the track the console is about to play.
  assert.match(studio, /useBackingTrack\(\)/);
  assert.match(studio, /backing\.transport\.trackId === options\.id/);
});
