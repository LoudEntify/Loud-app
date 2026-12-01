const P = () => (globalThis.__phone || {});
export const AUTH_CONFIGURED = true;
const q = (rows) => { const b = { select: () => b, eq: () => b, is: () => b, gte: () => b, order: () => b, limit: () => b, then: (ok) => Promise.resolve({ data: rows, error: null }).then(ok) }; return b; };
export function supabase() {
  return { from: (t) => q(t === 'shows' ? (P().shows ? P().shows : P().noShow ? [] : [{ id: 'show1', title: 'Friday live', slated_at: new Date(new Date().setHours(20, 0, 0, 0) + (new Date().getHours() >= 20 ? 86400000 : 0)).toISOString() }]) : t === 'places' ? [{ id: 'p1', name: 'Home studio' }] : []) };
}
const SESSION = { user: { id: 'u1' } };
const PROFILE = { role: 'artist' };
export function useSession() { return { session: SESSION, profile: PROFILE, loading: false, accessToken: 'tok' }; }
