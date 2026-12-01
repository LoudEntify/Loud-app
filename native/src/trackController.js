// The backing track's one owner.
//
// ── WHAT WENT WRONG (1 December) ──────────────────────────────
// Korey: "As I play the backing track the app appears to be lagging,
// with buttons not being responsive as they should."
//
// useBackingTrack() was a hook, and each screen that used it got its
// own copy of everything the hook did:
//
//   · its own timer, asking the phone for the playhead four times a
//     second;
//   · its own effect, re-sending the whole mixer configuration to the
//     phone every time the playhead moved, which is every time any of
//     those timers fired;
//   · its own full re-render of the whole screen on each of those.
//
// Three screens showed the track (Studio, Settings → Audio, Kit Check),
// plus the live console, and screens in this app stay mounted under the
// ones opened on top of them. So with a track playing there were several
// timers, each waking every screen, each screen then calling the phone
// again: the work grew with the SQUARE of the number of screens, and all
// of it ran on the one thread that also answers button presses.
//
// The web had this problem and its fix is in lib/audioHost.js: one
// owner outside every component, and screens that are views of it.
// backingTrackHost.js did that for the STATE on 8 November. This does it
// for the WORK:
//
//   · ONE timer, however many screens are open, and only while playing;
//   · the phone is told the mixer configuration when the configuration
//     changes (play, pause, volume, a new delay), never because the
//     playhead moved;
//   · a playhead that has not moved tells nobody.
//
// ── WHY IT IS A FUNCTION THAT IS HANDED EVERYTHING ────────────
// It imports nothing, like backingTrackHost.js and trackFetch.js and for
// their reason: the bundler's alias does not resolve in plain Node, and
// "how many times does it call the phone" is exactly the kind of claim
// that should be counted by a test and not asserted by a comment.
// tests/track-controller.test.mjs counts it.

/**
 * @param host    { get(), setTransport(next), setLoadedTrack(x), setFacts(patch), subscribeShape(fn) }
 * @param native  { loadBackingTrack(path, maxSeconds), setBackingTrack(config), backingTrackState(), unloadBackingTrack() }
 * @param rules   lib/audio/tracks.js: newTransport, loadTrack, unloadTrack, togglePlay, seekTo,
 *                reportPosition, setVolume, nativeTrackConfig, trackIdentityOk, describeIdentity,
 *                trackPlaybackAllowed
 * @param delay   { ms(), subscribe(fn), load() } — the measured headphone delay
 * @param timers  { set(fn, ms), clear(id) } — setInterval and clearInterval, or fakes
 */
export function createTrackController({
  host, native, rules, delay,
  captureRate = 48000, maxSeconds = 720, pollMs = 250,
  timers = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id) },
}) {
  const EMPTY = rules.newTransport();
  const transport = () => host.get().transport || EMPTY;
  const fileRate = () => host.get().fileRate ?? captureRate;
  const delayMs = () => { try { return Number(delay?.ms?.()) || 0; } catch { return 0; } };
  const configFor = (t) => rules.nativeTrackConfig({ transport: t, fileRate: fileRate(), captureRate, delayMs: delayMs() });

  let started = false;
  let timer = null;
  let reading = false;
  // The configuration the phone was last sent, as a string. Position is
  // not in it: the phone owns the playhead and is never told where it is
  // except by a seek.
  let sentKey = null;
  const keyOf = (t) => [t.trackId, t.state === 'playing', t.volume, fileRate(), delayMs()].join('|');

  /** Tell the phone the configuration, if it is not the one it already has. */
  function push() {
    const t = transport();
    if (t.state === 'empty') { sentKey = null; return; }
    const key = keyOf(t);
    if (key === sentKey) return;
    sentKey = key;
    const wasPlaying = t.state === 'playing';
    Promise.resolve(native.setBackingTrack(configFor(t))).then((r) => {
      // A pause comes back with where the phone actually stopped, which
      // can be up to one poll later than the last position this side
      // saw. A cue dropped while paused is stamped with the playhead, so
      // the playhead should be the real one.
      if (!wasPlaying && Number.isFinite(r?.positionSeconds)) {
        host.setTransport((now) => (now && now.state === 'paused' && Math.abs(now.positionS - r.positionSeconds) > 0.005
          ? rules.seekTo(now, r.positionSeconds) : now));
      }
    }).catch(() => { /* reported through the poll; never interrupts a show */ });
  }

  /** One read of the playhead. Never overlaps itself. */
  async function tick() {
    if (reading) return;
    reading = true;
    try {
      const s = await native.backingTrackState();
      if (!s?.loaded) return;
      host.setFacts({ reach: { heard: Boolean(s.playing), onAir: Boolean(s.reachingBroadcast) } });

      // The phone's sound output failed under the track. The transport
      // must not go on saying "Playing" over silence: pause it where it
      // had got to, and say why. Pressing play tries again.
      if (!s.playing && !s.ended && s.monitorError) {
        host.setFacts({ error: `The track stopped: ${s.monitorError}.` });
        host.setTransport((t) => (t && t.state === 'playing' ? rules.togglePlay(rules.reportPosition(t, s.positionSeconds)) : t));
        return;
      }

      host.setTransport((t) => {
        if (!t || t.state !== 'playing') return t;
        const next = rules.reportPosition(t, s.positionSeconds);
        // Nothing moved: return the same object, which tells nobody.
        return next.state === t.state && Math.abs(next.positionS - t.positionS) < 0.005 ? t : next;
      });
    } catch {
      /* a readout that cannot be read shows the last one */
    } finally {
      reading = false;
    }
  }

  /** The shape changed: maybe tell the phone, and run the timer only while playing. */
  function onShape() {
    push();
    const playing = transport().state === 'playing';
    if (playing && timer === null) timer = timers.set(tick, pollMs);
    if (!playing && timer !== null) { timers.clear(timer); timer = null; }
  }

  /** Begin owning the track. Safe to call from every screen: it happens once. */
  function start() {
    if (started) return;
    started = true;
    host.subscribeShape(onShape);
    try { delay?.subscribe?.(push); } catch { /* no delay store is no delay */ }
    try { delay?.load?.(); } catch { /* it is read again on the next push */ }
    onShape();
  }

  /**
   * Load a file. `rowHash` and `fileHash` are checked first: a cue sheet
   * is a list of times and times only mean anything against one
   * recording, so a file that is not the one the sheet was written
   * against is refused rather than played (lib/audio/tracks.js).
   *
   * Every refusal goes back to the caller as well as into the shared
   * state, so the screen that asked can show the reason it was given.
   */
  async function load({ path, trackId, rowHash, fileHash, headphones, title = null } = {}) {
    start();
    host.setFacts({ error: null });
    const refuse = (why) => { host.setFacts({ error: why }); return { ok: false, error: why }; };

    const allowed = rules.trackPlaybackAllowed({ headphones });
    if (!allowed.ok) return refuse(allowed.reason);

    const ident = rules.trackIdentityOk({ rowHash, fileHash });
    host.setFacts({ identity: ident });
    if (!ident.ok) return refuse(rules.describeIdentity(ident));

    let r;
    try { r = await native.loadBackingTrack(path, maxSeconds); } catch (e) { r = { ok: false, error: String(e?.message || e) }; }
    if (r?.outdated) return refuse(r.error);
    if (!r?.ok) {
      const said = typeof r?.error === 'string' && r.error.trim() ? r.error.trim() : null;
      return refuse(said ? `We could not read that track: ${said}.` : 'We could not read that track.');
    }

    sentKey = null;
    host.setLoadedTrack({ trackId, fileRate: r.sampleRate || captureRate, title, rowHash, headphones });
    // Paused at the start, which is the shared rule: on a phone the
    // track is mixed into the published audio, so one that began on load
    // would go out.
    host.setTransport(rules.loadTrack(rules.newTransport(), { trackId, durationS: r.durationSeconds || 0 }));
    return { ok: true, warn: allowed.warn };
  }

  async function unload() {
    try { await native.unloadBackingTrack(); } catch { /* it is gone as far as this side goes */ }
    host.setTransport(rules.unloadTrack);
    host.setLoadedTrack({});
    host.setFacts({ identity: null, error: null, reach: { heard: false, onAir: false } });
    sentKey = null;
  }

  async function togglePlay() {
    start();
    const now = host.get().transport;
    if (!now || now.state === 'empty') return;
    // Play on a track that has finished means "from the top". The
    // transport says so (togglePlay in lib/audio/tracks.js puts the
    // position at zero) and the phone has to be told as well: its own
    // playhead is parked at the end, and "play" from the end is nothing.
    // Sent before the transport changes, so the play that follows finds
    // the playhead already at the top.
    if (now.state === 'ended') {
      try { await native.setBackingTrack({ ...configFor(now), playing: false, seekSeconds: 0 }); } catch { /* the play below reports it */ }
    }
    if (now.state !== 'playing') host.setFacts({ error: null });
    host.setTransport(rules.togglePlay);
  }

  function setVolume(v) {
    host.setTransport((t) => (t ? rules.setVolume(t, v) : t));
  }

  // A seek has to reach the mixer as a seek rather than as a new
  // position: the native side holds the playhead, so telling it where
  // to go is the only way it moves.
  async function seek(positionS) {
    start();
    const before = host.get().transport;
    if (!before || before.state === 'empty') return;
    const next = rules.seekTo(before, positionS);
    // Marked as sent first, so the shape change the next line may cause
    // (a finished track becoming a paused one) does not send it twice.
    sentKey = keyOf(next);
    host.setTransport(next);
    try { await native.setBackingTrack({ ...configFor(next), seekSeconds: positionS }); } catch { /* the poll shows where it is */ }
  }

  return { start, load, unload, togglePlay, setVolume, seek, tick };
}
