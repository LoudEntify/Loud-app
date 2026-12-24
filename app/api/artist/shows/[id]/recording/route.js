// /api/artist/shows/:id/recording — is this show's recording ready to play?
//
//   GET  { state: 'ready' | 'finalising' | 'failed' | 'none', reason, cause, line,
//          recording: { id, duration_ms, visibility } | null, pending }
//
//   cause    for 'failed': 'too_big' | 'storage_refused' | 'no_storage' | null
//            (lib/pipeline/recordingWords.js), worked out from the
//            recorder's own words, which are in `reason`.
//   pending  a camera's own file (training) is still uploading; the page
//            keeps asking for a while so its row is written too.
//
// The post-show page asks this every few seconds after a show ends. With
// the real recorder the file reaches storage some time after End show,
// and nothing else writes the `recordings` row unless LiveKit's webhook
// is set up and can reach the site. Asking brings the row up to date
// (lib/pipeline/showRecording.js), so the answer and the row cannot
// disagree.
//
// Auth: verifyArtistAuth (bearer → artist) + loadOwnedShow, as every
// route under /api/artist/shows/:id. Only the show's own artist can ask,
// and the row it writes is that artist's, for that show, private until
// they choose otherwise. It hands out no link to the file: playing it is
// /api/recordings/:id/url, which has its own check.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { loadOwnedShow } from '../../../../../../lib/artistShow';
import { reconcileShowRecording, recordingLine, recorderCause } from '../../../../../../lib/pipeline/showRecording';
import { reconcileCameraRecordings, within, CAMERA_RECORDINGS_TIMEOUT_MS } from '../../../../../../lib/pipeline/cameraRecordings';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const cid = correlationFrom(request);
  const json = (body, status = 200) => withCorrelation(NextResponse.json(body, { status }), cid);
  const admin = getSupabaseAdmin();
  if (!admin) return json({ error: 'The server is not set up for this.' }, 500);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  const o = await loadOwnedShow(admin, params.id, auth.user.id);
  if (o.error) return json({ error: o.error }, o.status);
  const r = await reconcileShowRecording(admin, { show: o.show });
  // Each camera's own file for training: what became of it is written down here too, once its upload is over. Never shown, never waited on for long.
  const cams = o.show.actual_ended_at ? await within(CAMERA_RECORDINGS_TIMEOUT_MS, reconcileCameraRecordings(admin, { show: o.show })) : null;
  const waitedMs = o.show.actual_ended_at ? Math.max(0, Date.now() - Date.parse(o.show.actual_ended_at)) : 0;
  return json({ state: r.state, reason: r.reason, cause: r.state === 'failed' ? recorderCause(r.reason) : null, line: recordingLine(r.state, { reason: r.reason, waitedMs }), recording: r.recording, pending: Number(cams?.waiting) > 0 });
}
