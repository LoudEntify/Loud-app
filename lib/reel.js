// The order replays play in when someone swipes: the one they asked for,
// then the same artist's others, then everyone else's, newest first.
// `me` is whoever is signed in: their own private replays are theirs to
// swipe through; nobody else's private one is ever in the list.
export function reelOrder(asked, others = [], me = null) {
  const rest = others.filter((r) => r && r.id !== asked.id && (r.visibility === 'public' || (me && r.artist_id === me)));
  const newest = (a, b) => Date.parse(b.recorded_at || 0) - Date.parse(a.recorded_at || 0);
  return [
    asked,
    ...rest.filter((r) => r.artist_id === asked.artist_id).sort(newest),
    ...rest.filter((r) => r.artist_id !== asked.artist_id).sort(newest),
  ];
}
