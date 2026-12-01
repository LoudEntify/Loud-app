const P = () => (globalThis.__phone || {});
const state = { direction: { openingCut: 'main' }, audio: { preset: 'warm' } };
export async function api(path, { method = 'GET', body } = {}) {
  (P().calls || []).push(['api', method, path, body]);
  if (path === '/api/camfeed/pair') {
    if (body?.action === 'list') return { ok: true, data: { pairings: [] } };
    if (P().roomFails) return { ok: false, data: { error: 'We could not open your rehearsal room.' } };
    return { ok: true, data: { token: 't', url: 'wss://x', room: 'rehearsal-u1' } };
  }
  if (path === '/api/artist/direction') { if (method === 'PUT') state.direction = body.settings; return { ok: true, data: { settings: state.direction } }; }
  if (path === '/api/artist/audio') { if (method === 'PUT') state.audio = body.settings; return { ok: true, data: { settings: state.audio } }; }
  if (path.includes('/kit-check')) return P().saveFails ? { ok: false, data: {} } : { ok: true, data: { ok: true, saved: 7 } };
  return { ok: true, data: {} };
}
