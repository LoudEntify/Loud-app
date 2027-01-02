// The order replays play in when someone swipes: the one they asked for,
// then the same artist's others, then everyone else's, newest first.
export function reelOrder(asked, others = []) {
  const rest = others.filter((r) => r && r.id !== asked.id && r.visibility === 'public');
  const newest = (a, b) => Date.parse(b.recorded_at || 0) - Date.parse(a.recorded_at || 0);
  return [
    asked,
    ...rest.filter((r) => r.artist_id === asked.artist_id).sort(newest),
    ...rest.filter((r) => r.artist_id !== asked.artist_id).sort(newest),
  ];
}
