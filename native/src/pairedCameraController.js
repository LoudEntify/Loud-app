// A device being a camera, and nothing else: the one owner of that.
//
// lib/cameraLink.js has the rules and the story. This is the machine
// that follows them: redeem a code, send the picture, keep asking the
// server where the artist is, follow them into the show, stop when told
// to, and come back as a camera if the app is closed and opened again.
//
// It imports NOTHING and is handed everything it needs, like
// src/trackController.js, so it runs in plain Node with a pretend phone
// (tests/camera-link.test.mjs). src/pairedCamera.js gives it the real
// ones.
//
// ── ONE THING AT A TIME ───────────────────────────────────────
// Joining, changing lens, moving room and stopping all open or close
// the camera. Each waits its turn (`inTurn`), for the reason
// src/rehearsalRoom.js gives: a close that finishes late shuts the
// camera the next open just started, and the screen goes black with no
// error.

const IDLE = Object.freeze({
  phase: 'idle',            // idle | joining | live | failed
  role: null,
  context: 'rehearsal',
  sending: false,
  error: null,              // why joining failed
  line: null,               // why it stopped, when it was stopped for it
  facing: 'back',
  flip: false,
  turned: false,
  orientation: 'portrait',
  zoom: 1,
  limits: null,
  fps: 30,                  // frames a second asked for: 30, or 60 on a lens that can hold it
  rates: null,              // { choices, floats }: what this lens can hold (lib/camera/frameRate.js smoothChoices)
  notes: [],
  cue: null,                // what to tell whoever is holding the phone, during a dolly
  note: null,               // { seq, text }: what this camera has to say about the last request it carried out
});

// Wrapped, not passed bare: a browser's setInterval refuses to be called
// as a method of another object, and the screen harness runs in one.
const DEFAULT_TIMERS = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id) };

/**
 * @param api          (path, { method, body }) => { ok, status, data }
 * @param makeSession  (options) => CameraSession-like: start(), stop(), setZoom(z), setTurned(t), zoomLimits(), shot
 * @param storage      { get(), set(credential), clear() } — async
 * @param rules        lib/cameraLink.js: cleanPairCode, credentialFrom, cameraLinkStep
 *                     and, optionally, lib/cameraRemote.js: remoteSteps, reportOf.
 *                     With them this camera can be set from the controller.
 * @param flipFor      (facing, flipped) => 'auto' | 'on' | 'off'   (lib/camera/facing.js)
 * @param timers       { set(fn, ms), clear(id) }
 * @param pollMs       how often to ask the server, until it says otherwise
 */
export function createPairedCamera({ api, makeSession, storage, rules, flipFor, timers = DEFAULT_TIMERS, pollMs = 4000 }) {
  let state = IDLE;
  let session = null;
  let credential = null;
  let link = null;            // { room, generation }
  let pass = null;            // the newest { token, url, room, role, context, generation }
  let timer = null;
  let polling = false;
  let appliedSeq = 0;         // the last request from the controller this camera carried out
  let again = false;          // one more check-in is wanted as soon as the one in hand is done
  let run = 0;                // counts stops, so an overtaken join gives up
  let queue = Promise.resolve();
  const listeners = new Set();

  const set = (patch) => {
    state = Object.freeze({ ...state, ...patch });
    listeners.forEach((fn) => { try { fn(); } catch { /* a screen must not break the camera */ } });
  };
  const inTurn = (task) => { const next = queue.then(task, task); queue = next.catch(() => {}); return next; };
  const note = (line) => { if (line) set({ notes: [String(line), ...state.notes].slice(0, 3) }); };

  const onEvent = (kind, payload) => {
    if (kind === 'published') set({ sending: true });
    else if (kind === 'link' && payload?.state === 'disconnected') set({ sending: false });
    else if (kind === 'warning') note(payload);
    else if (kind === 'capability') note(payload?.line);
    else if (kind === 'frameRate' && payload?.changed) note(payload.reason);
    else if (kind === 'error') set({ sending: false, error: String(payload?.message || payload || 'The camera stopped.') });
    // The controller has asked something of this camera and the server
    // has tapped it on the shoulder (lib/cameraNudge.js): check in now
    // instead of at the next turn of the timer.
    else if (kind === 'nudge') poll();
  };

  /** Close whatever is open. Always in turn. */
  async function closeSession() {
    const s = session;
    session = null;
    if (s) await s.stop().catch(() => {});
  }

  /** Open a camera in the room `p` names, as the screen is set. Always in turn. */
  async function openSession(p, mine) {
    await closeSession();
    if (mine !== run) return false;
    const cam = makeSession({
      token: p.token, url: p.url, room: p.room,
      facing: state.facing, flip: flipFor(state.facing, state.flip),
      zoom: state.zoom, turned: state.turned,
      orientation: state.orientation,
      // 60 only where this lens can really hold it; otherwise 30 (steadyFps).
      frameRate: state.fps, steadyRate: true,
      // A camera on a stand sends no sound: the main device carries it.
      withAudio: false,
      onEvent,
    });
    try {
      await cam.start();
    } catch (e) {
      await cam.stop().catch(() => {});
      if (mine === run) set({ phase: 'failed', sending: false, error: String(e?.message || e) });
      return false;
    }
    if (mine !== run) { await cam.stop().catch(() => {}); return false; }
    session = cam;
    link = { room: p.room, generation: p.generation ?? 1 };
    let limits = null;
    try { limits = cam.zoomLimits(); } catch { limits = null; }
    let rates = null;
    try { const fr = cam.frameRates(); rates = { choices: fr.choices, floats: Boolean(fr.floats) }; } catch { rates = null; }
    // A lens that cannot hold 60 runs at 30, and the screen says 30.
    const fps = rates && !rates.choices.includes(state.fps) ? 30 : state.fps;
    set({ phase: 'live', sending: true, error: null, role: p.role || state.role, context: p.context || 'rehearsal', limits, rates, fps, zoom: cam.shot?.zoom ?? state.zoom });
    return true;
  }

  function startPolling() {
    if (timer != null) return;
    timer = timers.set(() => poll(), pollMs);
  }
  function stopPolling() {
    if (timer != null) { timers.clear(timer); timer = null; }
  }

  /** Ask the server where this camera should be, and do what it says. */
  async function poll() {
    if (!credential) return;
    // Asked to check in while a check-in is already on its way: that one
    // may have left before the controller's request was stored, so one
    // more follows it. Never more than one waiting.
    if (polling) { again = true; return; }
    polling = true;
    const mine = run;
    try {
      let answer;
      // The check-in carries this camera's own state up (zoom, lens,
      // mirror, turn and the zoom it can reach), so the controller shows
      // what the phone is really doing, and brings the controller's
      // request down (lib/cameraRemote.js).
      const report = rules.reportOf && state.phase === 'live' ? rules.reportOf(state, appliedSeq) : null;
      try { answer = await api('/api/camfeed/session', { method: 'POST', body: report ? { ...credential, state: report } : credential }); } catch { answer = null; }
      if (mine !== run) return;
      const step = rules.cameraLinkStep(link, answer);
      if (step.action === 'stay') { pass = step.pass; await followController(answer, mine); return; }
      if (step.action === 'move') {
        pass = step.pass;
        set({ sending: false });
        await inTurn(() => openSession(step.pass, mine));
        await followController(answer, mine);
        return;
      }
      if (step.action === 'stop') await stop({ forget: step.forget, line: step.line });
    } finally {
      polling = false;
      if (again) { again = false; if (mine === run) poll(); }
    }
  }

  /**
   * Do what the controller asked, once. The request is marked as done
   * before it is carried out: a lens that will not open must not be
   * tried again every four seconds for the rest of the show.
   */
  async function followController(answer, mine) {
    if (!rules.remoteSteps || state.phase !== 'live') return;
    const { seq, steps } = rules.remoteSteps(answer?.data?.remote, appliedSeq, state);
    if (seq === appliedSeq) return;
    appliedSeq = seq;
    // What was said about an earlier request does not belong to this one.
    if (state.note) set({ note: null });
    for (const s of steps) {
      if (mine !== run) return;
      if (s.do === 'lens') await setLens({ facing: s.facing, flip: s.flip });
      else if (s.do === 'turn') await setTurned(s.turned);
      else if (s.do === 'fps') { const done = await setFps(s.fps); if (!done) set({ note: { seq, text: `Not done: this lens cannot hold ${s.fps} frames a second.` } }); }
      else if (s.do === 'zoom') await setZoom(s.zoom);
      // A move can run for many seconds (a dolly: a count of three and
      // then up to fifteen). It is not waited for here, because this is
      // inside the check-in and a camera that stops checking in reads as
      // gone. It reports when it ends with a check-in of its own.
      else if (s.do === 'move') move(s.move, seq).then(() => { if (mine === run) poll(); }, () => {});
    }
    // Say what was done straight away, so the controller is not left
    // showing "Sent" until the next turn of the timer: one more
    // check-in follows this one (see poll).
    if (steps.length) again = true;
  }

  /**
   * A move asked for by the controller or the director: a moving zoom,
   * a pan, a bop, a dolly.
   *
   * Until 13 Dec a move the camera could not do (a pan below 1.5x, most
   * often) was dropped here without a word, and on the controller the
   * button simply did nothing. What the camera has to say now goes up
   * with its next check-in, marked with the request it is about.
   */
  async function move(m, seq = 0) {
    const s = session;
    if (!s || typeof s.move !== 'function') return;
    const cue = (phase, n) => { if (session === s && rules.dollyCue) set({ cue: rules.dollyCue(m, phase, n) }); };
    let r;
    try { r = await s.move(m, cue); } catch (e) { r = { refused: true, reason: String(e?.message || 'the camera could not do that') }; }
    if (session !== s) return;
    const said = r?.refused ? `Not done: ${r.reason || 'the camera could not do that'}` : (r?.reason || null);
    set({ zoom: r?.zoom ?? s.shot?.zoom ?? state.zoom, cue: null, note: said && seq ? { seq, text: String(said).slice(0, 160) } : null });
  }

  /**
   * Stop being a camera. `forget` throws the credential away so the app
   * opens normally next time; without it the device is still a camera
   * and comes back as one.
   */
  async function stop({ forget = true, line = null } = {}) {
    run += 1;
    stopPolling();
    const lens = { facing: state.facing, flip: state.flip, turned: state.turned, orientation: state.orientation };
    set({ ...IDLE, ...lens, line });
    link = null; pass = null;
    if (forget) { credential = null; await storage.clear().catch(() => {}); }
    await inTurn(closeSession);
  }

  /** Join with a code, scanned or typed. Resolves { ok, error }. */
  async function join(input) {
    const code = rules.cleanPairCode(input);
    if (!code) return { ok: false, error: 'That does not look like a code. It is six letters and numbers.' };
    if (state.phase === 'joining' || state.phase === 'live') return { ok: false, error: 'This device is already a camera.' };
    const mine = run;
    set({ phase: 'joining', error: null, line: null, notes: [] });
    let r;
    try { r = await api('/api/camfeed/pair', { method: 'POST', body: { code } }); } catch { r = null; }
    if (mine !== run) return { ok: false, error: null };
    if (!r?.ok || !r.data?.token) {
      const error = r?.data?.error || 'That code did not work. Ask for a new one on the main device.';
      set({ phase: 'idle', error });
      return { ok: false, error };
    }
    credential = rules.credentialFrom(r.data);
    // Kept before the camera opens: if the app is closed in the next
    // second, it still comes back as this camera.
    if (credential) await storage.set(credential).catch(() => {});
    pass = { token: r.data.token, url: r.data.url, room: r.data.room, role: r.data.role || null, context: r.data.context || 'rehearsal', generation: r.data.generation ?? 1 };
    set({ role: pass.role, context: pass.context });
    const ok = await inTurn(() => openSession(pass, mine));
    if (credential) startPolling();
    return { ok, error: ok ? null : state.error };
  }

  /**
   * The app was opened on a device that is already a camera. Ask the
   * server for a fresh pass and carry on. Resolves true when this device
   * is (still) a camera.
   */
  async function resume() {
    if (state.phase !== 'idle') return state.phase === 'live' || state.phase === 'joining';
    let stored = null;
    try { stored = await storage.get(); } catch { stored = null; }
    if (!stored?.pairingId || !stored?.deviceSecret) return false;
    credential = { pairingId: stored.pairingId, deviceSecret: stored.deviceSecret };
    const mine = run;
    set({ phase: 'joining', error: null, line: null });
    let answer;
    try { answer = await api('/api/camfeed/session', { method: 'POST', body: credential }); } catch { answer = null; }
    if (mine !== run) return false;
    const step = rules.cameraLinkStep(null, answer);
    if (step.action === 'stop') { await stop({ forget: step.forget, line: step.line }); return false; }
    if (step.action === 'wait') {
      // The server could not be asked. Still a camera: keep trying.
      set({ phase: 'failed', error: 'Could not reach Loudentify. Trying again.' });
      startPolling();
      return true;
    }
    pass = step.pass;
    await inTurn(() => openSession(step.pass, mine));
    startPolling();
    return true;
  }

  /** Try again after a failure, with the newest pass. */
  async function retry() {
    if (!credential) return false;
    const mine = run;
    set({ phase: 'joining', error: null });
    if (!pass) { await poll(); return state.phase === 'live'; }
    return inTurn(() => openSession(pass, mine));
  }

  /** Front or back, and Flip: both restart the camera in the same room. */
  async function setLens(patch) {
    const facing = patch.facing === 'front' || patch.facing === 'back' ? patch.facing : state.facing;
    const flip = patch.flip === undefined ? state.flip : Boolean(patch.flip);
    if (facing === state.facing && flip === state.flip) return;
    // A new lens starts wide: its zoom range is its own.
    set({ facing, flip, zoom: facing === state.facing ? state.zoom : 1, sending: false });
    if (!pass || state.phase === 'idle') return;
    const mine = run;
    await inTurn(() => openSession(pass, mine));
  }

  /**
   * 30 or 60 frames a second. Like a change of lens it restarts the
   * camera in the same room. 60 is refused on a lens that cannot hold
   * it. Resolves true when the camera is running at what was asked.
   */
  async function setFps(value) {
    const fps = Number(value) === 60 ? 60 : 30;
    if (fps === state.fps) return true;
    if (state.rates && !state.rates.choices.includes(fps)) return false;
    set({ fps, sending: false });
    if (!pass || state.phase === 'idle') return true;
    const mine = run;
    await inTurn(() => openSession(pass, mine));
    return state.fps === fps;
  }

  async function setZoom(target) {
    const s = session;
    if (!s) return;
    let r;
    try { r = await s.setZoom(target); } catch { r = null; }
    if (session === s) set({ zoom: r?.zoom ?? s.shot?.zoom ?? state.zoom });
  }

  async function setTurned(turned) {
    set({ turned: Boolean(turned) });
    const s = session;
    if (s) await s.setTurned(Boolean(turned)).catch(() => {});
  }

  /**
   * The Rotate button on a camera-only device: a quarter turn each
   * press, through upright, on its side, upside down, on its other
   * side. A camera on a stand can be mounted any of the four ways, and
   * nobody is at the main device to choose for it. Upright and upside
   * down differ by a half turn and need no restart; standing up and
   * lying down are different frame shapes, which the capturer is told
   * when it starts.
   */
  async function rotate() {
    const next = state.orientation === 'portrait'
      ? { orientation: 'landscape', turned: state.turned }
      : { orientation: 'portrait', turned: !state.turned };
    set({ ...next, sending: false });
    if (!pass || state.phase === 'idle') return;
    const mine = run;
    await inTurn(() => openSession(pass, mine));
  }

  return {
    get: () => state,
    session: () => session,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    join, resume, retry, stop, setLens, setZoom, setFps, setTurned, rotate, poll,
  };
}
