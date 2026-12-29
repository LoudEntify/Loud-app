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
//   storage  for a show with no recording: where the recorder is set to
//            save, against this site's own project ('same',
//            'other_project', 'not_supabase', 'unset', 'unknown_site':
//            lib/pipeline/recorderStorage.js). 'other_project' is then
//            the reason in `line`, and `cause` is null.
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
import { recorderStorageNote, recorderStorageLine } from '../../../../../../lib/pipeline/recorderStorage';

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
  // A show with no recording: is the recorder even pointed at this site's own storage? Addresses only, never a key.
  const missing = (r.state === 'failed' || r.state === 'none') && Boolean(o.show.actual_ended_at);
  const storage = missing ? recorderStorageNote() : null;
  if (storage) await noteRecorderStorage(admin, o.show.id, storage);
  const storageLine = recorderStorageLine(storage);
  return json({ state: r.state, reason: r.reason, cause: r.state === 'failed' && !storageLine ? recorderCause(r.reason) : null, storage: storage?.state || null, line: recordingLine(r.state, { reason: r.reason, waitedMs, storageLine }), recording: r.recording, pending: Number(cams?.waiting) > 0 });
}

/**
 * Write down where the recorder was set to save when a show ended with
 * no recording: the storage host and the two project refs. Once per
 * show for as long as the answer is the same; again when it changes, so
 * that a setting put right can be seen to be right. This is how a wrong storage setting is seen from the database,
 * without anybody opening Vercel. Never a key. Never in the way of the
 * answer.
 */
async function noteRecorderStorage(admin, showId, storage) {
  try {
    const { data } = await admin.from('health_events').select('detail').eq('show_id', String(showId)).eq('event_type', 'recorder_storage').order('id', { ascending: false }).limit(1);
    const last = data?.[0]?.detail;
    if (last && last.state === storage.state && last.recorderRef === storage.recorderRef && last.siteRef === storage.siteRef) return;
    await admin.from('health_events').insert({ show_id: String(showId), participant_identity: null, role: 'egress', event_type: 'recorder_storage', detail: storage, client_ts: new Date().toISOString() });
  } catch { /* a note, not a gate */ }
}
