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
  if (path.startsWith('/api/cue-sheets')) {
    if (method === 'POST') { if (P().saveCuesFails) return { ok: false, status: 500, data: { error: 'Save failed' } }; state.sheet = { cues: body.cues }; return { ok: true, data: { sheet: state.sheet } }; }
    return { ok: true, data: { sheet: P().sheet || state.sheet || null } };
  }
  if (path === '/api/artist/direction') { if (method === 'PUT') state.direction = body.settings; return { ok: true, data: { settings: state.direction } }; }
  if (path === '/api/artist/audio') { if (method === 'PUT') state.audio = body.settings; return { ok: true, data: { settings: state.audio } }; }
  if (path.includes('/kit-check')) return P().saveFails ? { ok: false, data: {} } : { ok: true, data: { ok: true, saved: 7 } };
  return { ok: true, data: {} };
}
