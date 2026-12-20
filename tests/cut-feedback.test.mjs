// The artist's verdict on a cut (lib/director/feedback.js). Korey, 20 Dec
// 2026: "A thumbs up or down for the artist on each cut."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanFeedback, cutsForReview, reviewLine, showClock, FEEDBACK_REASONS, VERDICTS } from '../lib/director/feedback.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const ID = '11111111-1111-4111-8111-111111111111';

test('the reasons on screen are exactly the codes the table allows', () => {
  const sql = read('supabase/migrations/20261012010000_director_data_spike.sql');
  const allowed = sql.match(/reason_code\s+text check \(reason_code in \(([^)]*)\)\)/)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  assert.deepEqual(FEEDBACK_REASONS.map((r) => r.code).sort(), [...allowed].sort());
  assert.deepEqual([...VERDICTS], sql.match(/verdict\s+text not null check \(verdict in \(([^)]*)\)\)/)[1].split(',').map((s) => s.trim().replace(/'/g, '')));
  assert.ok(FEEDBACK_REASONS.every((r) => r.label && !/-/.test(r.label)), 'said in plain words');
});

test('a verdict names one cut, by its id or by its number in the show, and nothing else gets through', () => {
  assert.deepEqual(cleanFeedback({ decision_id: ID.toUpperCase(), verdict: 'good', reason: 'too-early', note: 'free text' }), { verdict: 'good', reason: null, decisionId: ID, cutSeq: null }, 'a good cut needs no reason, and there is no free text');
  assert.deepEqual(cleanFeedback({ cut_seq: 7, verdict: 'bad', reason: 'wrong-camera' }), { verdict: 'bad', reason: 'wrong-camera', decisionId: null, cutSeq: 7 });
  assert.equal(cleanFeedback({ cut_seq: 7, verdict: 'bad', reason: 'because' }).reason, null, 'a reason nobody knows is left out, and the verdict stands');
  assert.equal(cleanFeedback({ decision_id: ID, cut_seq: 7, verdict: 'good' }).cutSeq, null, 'the id wins when both are given');
  for (const bad of [null, {}, { verdict: 'good' }, { cut_seq: 0, verdict: 'good' }, { cut_seq: 1.5, verdict: 'good' }, { cut_seq: 3, verdict: 'meh' }, { decision_id: 'nope', verdict: 'good' }]) assert.equal(cleanFeedback(bad), null);
});

const cut = (id, at, from, to, by, extra = {}) => ({ decision_id: id, decided_at: new Date(1_800_000_000_000 + at).toISOString(), payload: { type: 'programme', by, label: by === 'director' ? 'rules' : by === 'cue' ? 'human-cue' : 'human-live', cut: { from, to }, cut_seq: extra.seq ?? null, offset_ms: at, held_ms: extra.held ?? null } });

test('the review lists every cut, oldest first, with the newest verdict, and only cuts', () => {
  const decisions = [
    cut('b', 134000, 'main', 'close', 'director', { seq: 2, held: 9000 }),
    cut('a', 62000, null, 'main', 'controller', { seq: 1 }),
    { decision_id: 'm', decided_at: new Date(1_800_000_090_000).toISOString(), payload: { type: 'programme', by: 'controller', cut: null, changed: ['mode'] } },
    { decision_id: 'z', decided_at: new Date(1_800_000_095_000).toISOString(), payload: { type: 'camera', kind: 'bop' } },
    cut('c', 150000, 'close', 'side', 'cue', { seq: 3, held: 16000 }),
  ];
  const feedback = [
    { decision_id: 'b', verdict: 'good', reason_code: null, given_at: '2026-12-20T10:00:00Z' },
    { decision_id: 'b', verdict: 'bad', reason_code: 'too-early', given_at: '2026-12-20T10:05:00Z' },
  ];
  const cuts = cutsForReview(decisions, feedback);
  assert.deepEqual(cuts.map((c) => c.decision_id), ['a', 'b', 'c'], 'a change of mode and a camera move are not cuts to judge');
  assert.deepEqual(cuts.map((c) => [c.at, c.line, c.who]), [['01:02', 'Start to Main', 'By hand'], ['02:14', 'Main to Close', 'The director'], ['02:30', 'Close to Side', 'Your cue sheet']]);
  assert.deepEqual([cuts[1].verdict, cuts[1].reason, cuts[1].held_ms], ['bad', 'too-early', 9000], 'changing your mind adds a row and the newest one is the verdict');
  assert.deepEqual([cuts[0].verdict, cuts[2].verdict], [null, null]);
  assert.equal(reviewLine(cuts), '3 cuts. You have marked 1.');
  assert.equal(reviewLine([cuts[0]]), '1 cut. You have marked 0.');
  assert.equal(reviewLine([]), 'No cuts were recorded for this show.');
  assert.deepEqual(cutsForReview(null, null), []);
  assert.equal(showClock(3_725_000), '62:05'); assert.equal(showClock(null), ''); assert.equal(showClock(-5), '');
});

test('the route: the caller\'s own show only, a verdict only against a cut of that show, and the tables stay closed', () => {
  const route = read('app/api/artist/shows/[id]/decisions/route.js');
  assert.match(route, /verifyArtistAuth\(request\)/);
  assert.match(route, /loadOwnedShow\(admin, params\.id, auth\.user\.id\)/);
  assert.match(route, /\.eq\('session_id', show\.id\)\.eq\('payload->>type', 'programme'\)\.not\('payload->cut->>to', 'is', null\)/, 'a decision of this show, and a cut');
  assert.match(route, /if \(!decision \|\| decision\.payload\?\.cut == null\) return json\(\{ error: 'That cut is not one of this show\\'s\.' \}, 404, cid\);/);
  assert.match(route, /insert\(\{ session_id: show\.id, decision_id: decision\.decision_id, artist_id: auth\.user\.id, verdict: fb\.verdict, reason_code: fb\.reason \}\)/);
  assert.match(route, /\.eq\('session_id', show\.id\)\.eq\('artist_id', auth\.user\.id\)/, 'the artist sees their own verdicts');
  const sql = read('supabase/migrations/20261012010000_director_data_spike.sql');
  assert.match(sql, /alter table director_feedback\s+enable row level security;/);
  assert.match(sql, /create trigger director_feedback_append_only/);
});

test('the screens: thumbs on the board for the cut on air, and the whole show after it ends', () => {
  const board = read('components/artist/StudioBoard.jsx');
  assert.match(board, /\{live && program\.perf\.on \? <CutThumbs showId=\{showId\} accessToken=\{accessToken\} cutSeq=\{program\.cutSeq \|\| 0\} onError=\{say\} \/> : null\}/);
  const thumbs = read('components/artist/board/CutThumbs.jsx');
  assert.match(thumbs, /body: \{ cut_seq: seq, verdict, reason: reason \|\| undefined \}/);
  assert.match(thumbs, /useEffect\(\(\) => \{ setMark\(\{ seq: cutSeq, verdict: null, reason: null \}\); \}, \[cutSeq\]\);/, 'a new cut is a new question');
  for (const id of ['board-thumb-good', 'board-thumb-bad', 'board-thumb-reason-', 'board-thumb-line']) assert.ok(thumbs.includes(id), id);
  const review = read('components/artist/CutReview.jsx');
  assert.match(review, /body: \{ decision_id: cut\.decision_id, verdict, reason: reason \|\| undefined \}/);
  for (const id of ['cut-review-open', 'cut-review-row-', 'cut-review-good-', 'cut-review-bad-', 'cut-review-reason-', 'cut-review-line']) assert.ok(review.includes(id), id);
  assert.match(review, /minHeight: 44/, 'big enough to press');
  assert.match(read('components/artist/PostShowScreen.jsx'), /<CutReview showId=\{showId\} accessToken=\{accessToken\} \/>/);
});
