import { applyProgramChange, normaliseProgram } from '../../../lib/program.js';
const P = () => (globalThis.__phone || {});
const state = { direction: { openingCut: 'main' }, audio: { preset: 'warm' } };
export async function api(path, { method = 'GET', body } = {}) {
  (P().calls || []).push(['api', method, path, body]);
  if (path === '/api/camfeed/session') {
    return P().sessionAnswer || { ok: true, status: 200, data: { supported: true, token: 't2', url: 'wss://x', room: 'rehearsal-u1', role: 'close', context: 'rehearsal', generation: 1 } };
  }
  if (path === '/api/camfeed/pair') {
    if (body?.code) {
      return P().codeBad
        ? { ok: false, status: 410, data: { error: 'That pairing code has expired. Generate a new one.' } }
        : { ok: true, status: 200, data: { token: 't', url: 'wss://x', room: 'rehearsal-u1', role: 'close', context: 'rehearsal', pairingId: 'p1', deviceSecret: 's1', generation: 1 } };
    }
    if (body?.action === 'invite') return { ok: true, status: 200, data: { pairing: { code: 'ABC2K9', expiresAt: new Date(Date.now() + 600000).toISOString(), role: body.role } } };
    if (body?.action === 'migrate') return { ok: true, status: 200, data: { migrated: 0 } };
    if (body?.action === 'list') return { ok: true, data: { pairings: [] } };
    if (P().roomFails) return { ok: false, data: { error: 'We could not open your rehearsal room.' } };
    return { ok: true, data: { token: 't', url: 'wss://x', room: 'rehearsal-u1' } };
  }
  // Where a viewer watches (app/api/viewer/show/[id]/feed/route.js):
  // the final product when __phone.feedMode is 'program', the show's
  // own room otherwise. __phone.feedLater makes the final product
  // arrive later: 'direct' is answered until it is set to true.
  if (/^\/api\/viewer\/show\/[^/]+\/feed/.test(path)) {
    (globalThis.__feedAsks = globalThis.__feedAsks || []).push(path);
    const mode = !/want=direct/.test(path) && (P().feedMode === 'program' || P().feedLater === true) ? 'program' : 'direct';
    if (/check=1/.test(path)) return { ok: true, data: { mode } };
    return { ok: true, data: { mode, room: mode === 'program' ? 'show-abc-audience' : 'show-abc', url: 'wss://pretend', token: mode === 'program' ? 'show-abc-audience' : 'show-abc' } };
  }
  if (path.startsWith('/api/viewer/show/')) {
    if (path.endsWith('/me')) return { ok: true, data: { following: false, reminded: false, myVote: null } };
    const show = { id: 'show1', title: 'Friday live', delivery: 'loudentify-live', performance_mode: 'solo', orientation: 'portrait', room_name: 'show-abc', derived_state: 'live', actual_started_at: new Date(Date.now() - 60000).toISOString(), cover_url: null, artist: { id: 'a1', username: 'korey', display_name: 'Korey' }, ...(P().show || {}) };
    return { ok: true, data: { show, viewers: P().viewers ?? 248, prompt: P().prompt || null, following: false, reminded: false } };
  }
  if (path.startsWith('/api/viewer/comments')) {
    if (method === 'POST') return { ok: true, data: { comment: { id: 900 + Math.floor(Math.random() * 99), author: 'You', body: body.body } } };
    return { ok: true, data: { comments: /after=0/.test(path) ? (P().comments || [{ id: 1, author: 'Ama', body: 'This one is my favourite' }, { id: 2, author: 'Tobi', body: 'Turn it up \uD83D\uDD25' }, { id: 3, author: 'Korey', body: 'Thank you all for coming, this next one is new and it is a long message to see how it wraps' }]) : [] } };
  }
  if (path === '/api/viewer/feed') return P().feedFails ? { ok: false, status: 503, data: { error: 'Could not load Discover.' } } : { ok: true, data: { cards: P().feed || [], signedIn: true } };
  if (path === '/api/events') return { ok: true, data: { ok: true } };
  if (/^\/api\/artist\/shows\/[^/]+\/console$/.test(path)) {
    const show = { id: 'show1', title: 'Friday live', room_name: 'show-abc', performance_mode: 'solo', orientation: 'portrait', delivery: 'loudentify-live', look: { lut: 'none', strength: 1 }, actual_started_at: P().notStarted ? null : new Date(Date.now() - 125000).toISOString(), actual_ended_at: null, ...(P().consoleShow || {}) };
    return { ok: true, data: { show, slot: 'a', cameras: P().rig || { main: { live: true }, close: { live: true } }, brollCount: 0, direction: state.direction, program: P().program || null } };
  }
  if (/^\/api\/artist\/shows\/[^/]+\/program$/.test(path)) {
    if (P().programFails) return { ok: false, status: 503, data: { error: 'We could not make that change. Try again.' } };
    const r = applyProgramChange(state.program || P().program || null, { take: body?.take, mode: body?.mode, look: body?.look, transition: body?.transition, perform: body?.perform, direction: body?.direction }, { by: body?.by });
    if (r.refused) return { ok: false, status: 400, data: { error: r.refused } };
    state.program = r.program; if (r.showLook) state.showLook = r.showLook;
    return { ok: true, status: 200, data: { ok: true, program: r.program, look: state.showLook || null, changed: r.changed, roomTold: true } };
  }
  if (/^\/api\/artist\/shows\/[^/]+\/tick$/.test(path)) return { ok: true, data: { live: !P().notStarted, viewers: 12, delivery: { state: 'live' }, program: normaliseProgram(state.program || P().program || null) } };
  if (path === '/api/performer/join-show') return { ok: true, status: 200, data: { livekitToken: 't', livekitUrl: 'wss://pretend', token: 't', url: 'wss://pretend', room: 'show-abc', roomName: 'show-abc', slot: 'a', identity: 'contestant-a-me' } };
  if (path === '/api/viewer/vote') return { ok: true, data: { ok: true } };
  if (path === '/api/reactions') return { ok: true, data: { ok: true } };
  if (path.startsWith('/api/token')) return { ok: true, data: { token: 't', url: 'wss://pretend' } };
  if (path.startsWith('/api/cue-sheets')) {
    if (method === 'POST') { if (P().saveCuesFails) return { ok: false, status: 500, data: { error: 'Save failed' } }; state.sheet = { cues: body.cues }; return { ok: true, data: { sheet: state.sheet } }; }
    return { ok: true, data: { sheet: P().sheet || state.sheet || null } };
  }
  if (path === '/api/artist/direction') { if (method === 'PUT') state.direction = body.settings; return { ok: true, data: { settings: state.direction } }; }
  if (path === '/api/artist/audio') { if (method === 'PUT') state.audio = body.settings; return { ok: true, data: { settings: state.audio } }; }
  if (path.includes('/kit-check')) return P().saveFails ? { ok: false, data: {} } : { ok: true, data: { ok: true, saved: 7 } };
  return { ok: true, data: {} };
}
