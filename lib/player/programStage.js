// lib/player/programStage.js — the programme, drawn in a browser.
//
// Korey, 2 Dec: "There is that problematic microsecond blackness during
// camera cuts which we fixed before pilot. We should fix that now on this
// new version. Cuts between camera feeds should be seamless. No black
// spots, no overlaps, just quick and immediate cuts." And: "ensure all
// the effects are functional for the feeds selected and transitions and
// effects are equally functional."
//
// ── WHY THERE WAS A BLACK FRAME ───────────────────────────────
// The viewer's screen had one <video> and, on a cut, took the old camera
// off it and put the new one on. A <video> that has just been given a
// new source has nothing to show until the first frame of that source
// has been decoded, and for that moment it shows its background.
//
// ── WHAT THIS DOES ────────────────────────────────────────────
// Every camera in the show has its own <video>, attached once when the
// camera appears and left alone until it leaves. All of them are playing
// all the time, one on top of the other. A cut changes which one is on
// top, and nothing else: there is no moment with nothing to show,
// because the camera being cut to was already showing, underneath.
// A camera that has only just arrived and has no frame yet is not put on
// top until it has one; the camera already on air stays there meanwhile.
//
// A look (lib/pipeline/lut.js) is drawn by the same GPU pass the
// recorder uses (lib/pipeline/lutGl.js), so a show looks the same
// watched here as recorded. It is per camera: each picture is graded
// with its own camera's look. A camera with no look is shown as the
// <video> itself, untouched, which costs nothing.
//
// A transition (lib/pipeline/transitions.js) is drawn by the recorder's
// own renderTransition, over the two pictures, for its few hundred
// milliseconds, and then gets out of the way.
//
// A camera that stops arriving while it is on air (its phone dies, the
// final product stops) is not taken off the screen. A still of it stays
// where it was until whatever is asked for next has a frame of its own,
// so there is something to look at for that moment too. A browser does
// not promise to keep the last frame of a stream that has ended, so the
// still is this stage's own: a copy of what is on air, taken a couple of
// times a second.
//
// If the browser has no WebGL, looks are not drawn and everything else
// carries on. Nothing here can stop a show.
//
// PRD rows 15, 16, 139. S&I: Real-time media.
import { lookPlan } from '../pipeline/lut.js';
import { createLutPass } from '../pipeline/lutGl.js';
import { renderTransition } from '../pipeline/compositor.js';
import { transitionFrame, TRANSITIONS } from '../pipeline/transitions.js';
import { lookIsOn } from '../program.js';
import { GROUP_ROLES, GROUP_BAR_COLOUR, GROUP_TILE_COLOUR } from '../pipeline/groupShow.js';

/** How long a cut waits for a camera that has no frame yet before going to it anyway. */
export const WAIT_FOR_FIRST_FRAME_MS = 1500;
/** The longest side of the picture a transition is drawn at. */
const FX_LONG_SIDE = 960;
/** How often a still is kept of what is on air, and its longest side. */
const STILL_EVERY_MS = 400;
const STILL_LONG_SIDE = 640;

const ready = (video) => Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
const sameLook = (a, b) => (a?.lut || 'none') === (b?.lut || 'none') && Number(a?.strength ?? 1) === Number(b?.strength ?? 1);

/**
 * @param fit  'cover' fills the space and crops, 'contain' shows the whole picture
 * @returns { mount, setFeeds, setProgram, setFit, destroy, debug, sample }
 */
export function createProgramStage({ fit = 'cover', onChange = null } = {}) {
  let host = null;
  let box = null;                    // the element everything is put in
  let backdrop = null;               // a navy sheet between cameras off air and the pictures of a group show
  let fitNow = fit;
  const feeds = new Map();           // identity -> { identity, track, video }
  const ghosts = new Map();          // identity -> { identity, video } : a camera that left while on air; `video` is the still kept of it (a canvas)
  let stillTimer = 0;
  let asked = [];                    // what should be on screen: [{ identity, role, rect, look }]
  const shown = [];                  // what is: per layer, { identity, since, waitingFor, waitingSince }
  const grades = new Map();          // key -> { canvas, pass } : one GPU pass per place a look is drawn
  let transition = { type: 'cut', durationMs: 0 };
  let fx = null;                     // a transition in flight
  let fxCanvas = null;
  let offA = null; let offB = null;
  let raf = 0;
  let noGl = false;
  let cuts = 0;
  let telling = false;

  /** Tell whoever asked that what is on screen has changed. After the fact, never in the middle of a change. */
  function tell() {
    if (!onChange || telling) return;
    telling = true;
    Promise.resolve().then(() => { telling = false; if (box) { try { onChange(); } catch { /* a listener must not break the stage */ } } });
  }
  const here = (identity) => feeds.has(identity) || ghosts.has(identity);
  const dropGhost = (identity) => { const g = ghosts.get(identity); if (g) { g.video.remove(); ghosts.delete(identity); } };
  /** A last frame is kept only while it is what a place is showing, and its camera has not come back with a picture. */
  function sweepGhosts() {
    for (const [identity] of ghosts) {
      const onScreen = shown.some((x, i) => x?.identity === identity && asked[i]);
      if (!onScreen || ready(feeds.get(identity)?.video)) dropGhost(identity);
    }
  }

  const el = (tag, css) => { const e = document.createElement(tag); e.style.cssText = css; return e; };

  /** Keep a still of each camera on air, in case it stops arriving. */
  function keepStills() {
    shown.forEach((x, i) => {
      const f = x?.identity && asked[i] ? feeds.get(x.identity) : null;
      if (!f || !ready(f.video)) return;
      const vw = f.video.videoWidth; const vh = f.video.videoHeight;
      const scale = Math.min(1, STILL_LONG_SIDE / Math.max(vw, vh));
      const w = Math.max(2, Math.round(vw * scale)); const h = Math.max(2, Math.round(vh * scale));
      if (!f.still) f.still = document.createElement('canvas');
      if (f.still.width !== w || f.still.height !== h) { f.still.width = w; f.still.height = h; }
      try { f.still.getContext('2d').drawImage(f.video, 0, 0, w, h); f.hasStill = true; } catch { /* a frame that could not be read: the last still stands */ }
    });
  }
  const place = (node, rect, z, round) => {
    node.style.left = `${rect.x * 100}%`; node.style.top = `${rect.y * 100}%`;
    node.style.width = `${rect.w * 100}%`; node.style.height = `${rect.h * 100}%`;
    node.style.zIndex = String(z);
    node.style.borderRadius = round ? '10px' : '0';
  };
  const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
  // A small picture laid over the main one: the Versus corner. Drawn
  // above, rounded, always filled.
  const isInset = (role) => role === 'corner';
  // A group show (lib/pipeline/groupShow.js): every picture is fitted
  // whole into its box, never cut to it, whichever way the camera is
  // held. What the picture does not cover is the app's navy.
  const isGroupRole = (role) => GROUP_ROLES.includes(role);
  const fitOf = (L) => (isInset(L.role) ? 'cover' : isGroupRole(L.role) ? 'contain' : fitNow);
  const dress = (node, L) => {
    node.style.objectFit = fitOf(L);
    node.style.background = L.role === 'thumb' ? GROUP_TILE_COLOUR : 'transparent';
    if (L.role === 'thumb') node.style.borderRadius = '8px';
  };

  function gradeFor(key) {
    if (noGl) return null;
    let g = grades.get(key);
    if (g) return g;
    const canvas = el('canvas', 'position:absolute;left:0;top:0;width:100%;height:100%;display:none;pointer-events:none;background:transparent');
    let pass = null;
    try { pass = createLutPass(canvas); } catch { pass = null; }
    if (!pass) { noGl = true; return null; }
    g = { canvas, pass, lookKey: null };
    grades.set(key, g);
    box?.appendChild(canvas);
    return g;
  }

  /** Draw one camera through its look into that place's canvas. Returns the canvas, or null if it could not. */
  function grade(key, video, look) {
    const g = gradeFor(key);
    if (!g || !ready(video)) return null;
    const k = `${look.lut}@${look.strength}`;
    try {
      if (g.lookKey !== k) { g.pass.setLook(lookPlan({ lut: look.lut, strength: look.strength })); g.lookKey = k; }
      return g.pass.apply(video, null);
    } catch { return null; }
  }

  /** Put every element where it belongs. Cheap; called whenever anything changes. */
  function layout() {
    if (!box) return;
    // In a group show the pictures do not cover the frame, so a camera
    // that is playing underneath (not on air) must not show through.
    if (backdrop) backdrop.style.display = asked.some((L) => isGroupRole(L.role)) ? 'block' : 'none';
    const onTop = new Map();   // identity -> layer index
    shown.forEach((s, i) => { if (s?.identity && asked[i]) onTop.set(s.identity, i); });
    for (const g of ghosts.values()) {
      const i = onTop.get(g.identity);
      if (i === undefined) continue;
      const L = asked[i]; const corner = isInset(L.role);
      place(g.video, L.rect, corner ? 4 : 2, corner);
      dress(g.video, L);
    }
    for (const f of feeds.values()) {
      const i = onTop.get(f.identity);
      if (i === undefined || ghosts.has(f.identity)) {
        // Not on air: still playing, full size, underneath everything.
        place(f.video, WHOLE, 0, false);
        f.video.style.objectFit = 'cover';
        f.video.style.background = 'transparent';
        f.video.dataset.onAir = '';
      } else {
        const L = asked[i];
        const corner = isInset(L.role);
        place(f.video, L.rect, corner ? 4 : 2, corner);
        dress(f.video, L);
        f.video.dataset.onAir = String(i);
      }
    }
    // A place that has a look needs its canvas before the first graded
    // frame is drawn into it, or there is nothing here to put in place.
    shown.forEach((s, i) => { if (s?.identity && asked[i] && lookIsOn(s.look)) gradeFor(`L${i}`); });
    // The graded picture sits exactly over its camera.
    for (const [key, g] of grades) {
      const m = /^L(\d+)$/.exec(key);
      if (!m) { g.canvas.style.display = 'none'; continue; }
      const i = Number(m[1]); const L = asked[i]; const s = shown[i];
      const on = Boolean(L && s?.identity && lookIsOn(s.look));
      g.canvas.style.display = on ? 'block' : 'none';
      if (on) { const corner = isInset(L.role); place(g.canvas, L.rect, corner ? 5 : 3, corner); dress(g.canvas, L); }
    }
  }

  const needsLoop = () => Boolean(fx) || ghosts.size > 0 && [...ghosts.keys()].some((id) => feeds.has(id)) || shown.some((s, i) => s && asked[i] && (s.waitingFor || lookIsOn(s.look)));
  function wake() { if (!raf && box && needsLoop()) raf = requestAnimationFrame(frame); }

  function frame(now) {
    raf = 0;
    if (!box) return;
    let moved = false;

    // A cut that was waiting for its camera's first frame.
    shown.forEach((s, i) => {
      if (!s?.waitingFor) return;
      const f = feeds.get(s.waitingFor);
      const waited = now - s.waitingSince;
      if (!f) { s.waitingFor = null; return; }
      if (ready(f.video)) {
        // It has its picture. If a transition was asked for, this is
        // where it starts: a camera that had to be waited for is still
        // faded to, not cut to.
        const to = s.waitingFor; const look = s.waitingLook;
        s.waitingFor = null;
        if (!startFx(i, to, look)) take(i, to, look, now);
        moved = true;
      } else if (waited >= WAIT_FOR_FIRST_FRAME_MS || !here(s.identity)) { take(i, s.waitingFor, s.waitingLook, now); moved = true; }
    });
    // A camera that came back: its last frame gives way once it has a new one.
    if (ghosts.size) { const had = ghosts.size; sweepGhosts(); if (ghosts.size !== had) moved = true; }

    // The looks.
    shown.forEach((s, i) => {
      if (!s?.identity || !asked[i] || !lookIsOn(s.look)) return;
      const f = feeds.get(s.identity);
      if (f && !grade(`L${i}`, f.video, s.look)) { /* no frame or no GPU: the plain picture underneath shows */ }
    });

    // A transition.
    if (fx) {
      const u = (now - fx.startedAt) / fx.durationMs;
      if (u >= 1 || !drawFx(Math.max(0, u))) endFx();
    }

    if (moved) layout();
    wake();
  }

  /** Layer `i` now shows `identity`. The only place a camera goes on air. */
  function take(i, identity, look, now = performance.now()) {
    const was = shown[i]?.identity || null;
    shown[i] = { identity, look, since: now, waitingFor: null, waitingSince: 0, waitingLook: null };
    if (was && was !== identity) cuts += 1;
    sweepGhosts();
    tell();
  }

  // ── transitions ─────────────────────────────────────────────
  function sizeFx() {
    const w = box.clientWidth || 360; const h = box.clientHeight || 640;
    const scale = Math.min(1, FX_LONG_SIDE / Math.max(w, h)) * Math.min(2, globalThis.devicePixelRatio || 1);
    return { w: Math.max(2, Math.round(w * scale)), h: Math.max(2, Math.round(h * scale)) };
  }
  /** One camera, through its look if it has one, drawn to fill a frame-shaped canvas. */
  function composeInto(canvas, key, identity, look) {
    const f = feeds.get(identity);
    if (!f || !ready(f.video)) return false;
    const src = lookIsOn(look) ? (grade(key, f.video, look) || f.video) : f.video;
    const sw = src.videoWidth || src.width; const sh = src.videoHeight || src.height;
    if (!sw || !sh) return false;
    const c = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    const scale = fitNow === 'contain' ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh);
    c.fillStyle = '#011627'; c.fillRect(0, 0, w, h);
    c.drawImage(src, (w - sw * scale) / 2, (h - sh * scale) / 2, sw * scale, sh * scale);
    return true;
  }
  function drawFx(u) {
    if (!fx || !fxCanvas) return false;
    try {
      if (!composeInto(offA, 'fxA', fx.from, fx.fromLook)) return false;
      if (!composeInto(offB, 'fxB', fx.to, fx.toLook)) return false;
      const f = transitionFrame(fx.type, u, { seed: fx.seed });
      renderTransition(fxCanvas.getContext('2d'), fxCanvas.width, fxCanvas.height, f, { outgoing: offA, incoming: offB });
      return true;
    } catch { return false; }
  }
  function startFx(i, to, toLook) {
    const from = shown[i];
    const t = transition;
    if (!from?.identity || t.type === 'cut' || !t.durationMs) return false;
    if (asked.length !== 1 || asked[i].role !== 'full') return false;      // one full picture giving way to another
    if (!ready(feeds.get(to)?.video) || !ready(feeds.get(from.identity)?.video)) return false;
    const size = sizeFx();
    if (!fxCanvas) {
      fxCanvas = el('canvas', 'position:absolute;left:0;top:0;width:100%;height:100%;display:none;pointer-events:none;z-index:6');
      box.appendChild(fxCanvas);
      offA = document.createElement('canvas'); offB = document.createElement('canvas');
    }
    for (const c of [fxCanvas, offA, offB]) { if (c.width !== size.w || c.height !== size.h) { c.width = size.w; c.height = size.h; } }
    fx = { type: t.type, durationMs: t.durationMs, startedAt: performance.now(), from: from.identity, fromLook: from.look, to, toLook, seed: (cuts % 97) + 1 };
    // The first frame is the outgoing picture. It is drawn before the
    // canvas is shown and before the camera underneath changes, so the
    // transition starts from exactly what was on screen.
    if (!drawFx(0)) { fx = null; return false; }
    fxCanvas.style.display = 'block';
    take(i, to, toLook);
    return true;
  }
  function endFx() {
    fx = null;
    if (fxCanvas) fxCanvas.style.display = 'none';
    tell();
  }

  /** Bring what is shown into line with what is asked for. */
  function reconcile() {
    if (!box) return;
    const now = performance.now();
    shown.length = asked.length;
    asked.forEach((L, i) => {
      const s = shown[i];
      if (!L.identity || !feeds.has(L.identity)) return;      // nothing to show for this place yet: leave what is there
      if (!s?.identity || !here(s.identity)) { take(i, L.identity, L.look, now); return; }
      if (s.identity === L.identity) {
        s.waitingFor = null;
        if (!sameLook(s.look, L.look)) s.look = L.look;        // a look changes on the next frame, no cut
        return;
      }
      if (startFx(i, L.identity, L.look)) return;
      if (ready(feeds.get(L.identity).video)) { take(i, L.identity, L.look, now); return; }
      // The camera being cut to has no frame yet. Hold what is on air.
      if (s.waitingFor !== L.identity) { s.waitingFor = L.identity; s.waitingSince = now; }
      s.waitingLook = L.look;
    });
    layout();
    wake();
  }

  return {
    mount(element) {
      host = element;
      box = el('div', 'position:absolute;inset:0;overflow:hidden;background:#011627');
      box.dataset.testid = 'program-stage';
      backdrop = el('div', `position:absolute;inset:0;z-index:1;display:none;background:${GROUP_BAR_COLOUR}`);
      box.appendChild(backdrop);
      host.appendChild(box);
      stillTimer = setInterval(keepStills, STILL_EVERY_MS);
      return this;
    },

    /** The cameras that are sending: [{ identity, track }]. `track.attach(video)` puts its picture on a <video>. */
    setFeeds(list = []) {
      if (!box) return;
      const now = new Map((list || []).filter((c) => c?.identity && c.track).map((c) => [c.identity, c]));
      for (const [identity, f] of feeds) {
        const next = now.get(identity);
        if (next && next.track === f.track) continue;
        feeds.delete(identity);
        // On air and gone: keep its last frame where it is.
        const onScreen = shown.some((x, i) => x?.identity === identity && asked[i]);
        if (onScreen && !ghosts.has(identity) && f.hasStill) {
          f.still.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none';
          f.still.dataset.held = identity;
          box.appendChild(f.still);
          ghosts.set(identity, { identity, video: f.still });
        }
        try { f.track.detach?.(f.video); } catch { /* already gone */ }
        f.video.remove();
      }
      for (const [identity, c] of now) {
        if (feeds.has(identity)) continue;
        const video = el('video', 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;background:transparent;z-index:0');
        video.autoplay = true; video.playsInline = true; video.muted = true;   // the picture; sound is separate
        video.dataset.camera = identity;
        box.appendChild(video);
        try { c.track.attach(video); } catch { /* a track that has gone */ }
        video.play?.().catch(() => {});
        feeds.set(identity, { identity, track: c.track, video });
      }
      reconcile();
    },

    /**
     * What should be on screen.
     * @param layers      [{ identity, role: 'full' | 'half' | 'corner' | 'stage' | 'cell' | 'thumb', rect: { x, y, w, h } as shares of the space, look: { lut, strength } }]
     * @param transition  { type, durationMs }: how a full picture gives way to the next
     */
    setProgram({ layers = [], transition: t = null } = {}) {
      asked = (layers || []).filter((L) => L && L.rect).map((L) => ({ identity: L.identity || null, role: L.role || 'full', rect: L.rect, look: L.look || { lut: 'none', strength: 1 } }));
      transition = t && TRANSITIONS[t.type] ? { type: t.type, durationMs: Number(t.durationMs) || TRANSITIONS[t.type].durationMs } : { type: 'cut', durationMs: 0 };
      reconcile();
    },

    setFit(next) { fitNow = next === 'contain' ? 'contain' : 'cover'; layout(); },

    /** How many pictures are on screen right now, from cameras that are arriving (a held last frame is not one). */
    showing() { return shown.filter((s, i) => s?.identity && asked[i] && feeds.has(s.identity)).length; },

    /**
     * The pictures on screen, by whose they are: what each place is
     * showing, and the one a transition is still leaving. A player that
     * takes only the feeds it needs keeps these and lets the rest go.
     */
    onAir() {
      const out = [];
      shown.forEach((s, i) => { if (s?.identity && asked[i] && !out.includes(s.identity)) out.push(s.identity); });
      if (fx?.from && !out.includes(fx.from)) out.push(fx.from);
      return out;
    },

    /** For the tests and for a fault report: what is where. */
    debug() {
      return {
        feeds: [...feeds.keys()],
        held: [...ghosts.keys()],
        cuts,
        fx: fx ? { type: fx.type, from: fx.from, to: fx.to } : null,
        gl: !noGl,
        layers: asked.map((L, i) => ({
          asked: L.identity, shown: shown[i]?.identity || null, waitingFor: shown[i]?.waitingFor || null, role: L.role, rect: L.rect,
          look: shown[i]?.look || null, graded: Boolean(shown[i] && lookIsOn(shown[i].look) && grades.get(`L${i}`)?.canvas.style.display === 'block'),
          live: ready(feeds.get(shown[i]?.identity)?.video),
        })),
      };
    },

    /**
     * The colour in the middle of what layer `i` is showing, as [r, g, b],
     * or null when there is nothing to read. It reads the thing a viewer
     * is looking at: the transition while one runs, the graded picture
     * when there is a look, the camera otherwise.
     */
    sample(i = 0) {
      const s = shown[i]; if (!box || !s?.identity) return null;
      const g = grades.get(`L${i}`);
      const src = fx && fxCanvas ? fxCanvas : (lookIsOn(s.look) && g && g.canvas.style.display === 'block' && g.canvas.width ? g.canvas : (ghosts.get(s.identity) || feeds.get(s.identity))?.video);
      const sw = src?.videoWidth || src?.width; const sh = src?.videoHeight || src?.height;
      if (!src || !sw || !sh) return null;
      try {
        const c = document.createElement('canvas'); c.width = 4; c.height = 4;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(src, sw * 0.25, sh * 0.2, sw * 0.5, sh * 0.15, 0, 0, 4, 4);
        const d = x.getImageData(1, 1, 1, 1).data;
        return [d[0], d[1], d[2]];
      } catch { return null; }
    },

    destroy() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearInterval(stillTimer); stillTimer = 0;
      for (const f of feeds.values()) { try { f.track.detach?.(f.video); } catch { /* gone */ } f.video.remove(); }
      for (const g of ghosts.values()) g.video.remove();
      ghosts.clear();
      feeds.clear(); grades.clear(); shown.length = 0; asked = []; fx = null;
      try { box?.remove(); } catch { /* gone */ }
      box = null; backdrop = null; host = null; fxCanvas = null; offA = null; offB = null;
    },
  };
}
