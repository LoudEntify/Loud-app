// POST /api/artist/cover/register — step three of putting a cover on a
// show: confirm what actually landed in storage and hand back its
// public address, which the booking then carries.
//
// Who: a signed-in artist, and only for an address in their own folder.
// The size is read from storage, not from the caller: step one trusted
// a number from a phone, this does not. The bucket itself also refuses
// anything over the limit or of another type.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../lib/correlation';
import { COVER_BUCKET, MAX_COVER_BYTES, MAX_COVER_MB, megabytesOf, isOwnCoverPath, coverPublicUrl, coverKindOfUrl, coverKindOfType } from '../../../../../lib/showCover';

export async function POST(request) {
  const cid = correlationFrom(request);
  const answer = (body, status = 200) => withCorrelation(NextResponse.json(body, { status }), cid);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return answer({ error: auth.error }, auth.status);

  const body = await request.json().catch(() => ({}));
  const path = String(body.path || '');
  if (!isOwnCoverPath(path, auth.user.id)) return answer({ error: 'That is not your upload.' }, 403);

  const admin = getSupabaseAdmin();
  const folder = path.slice(0, path.lastIndexOf('/'));
  const name = path.slice(path.lastIndexOf('/') + 1);
  const { data: listed, error } = await admin.storage.from(COVER_BUCKET).list(folder, { search: name, limit: 1 });
  if (error) { console.error('[cover/register]', cid, error); return answer({ error: 'We could not confirm the upload. Try again.' }, 500); }
  const object = (listed || []).find((o) => o.name === name);
  if (!object) return answer({ error: 'The upload did not finish. Nothing was saved. Try again.' }, 409);

  const drop = async () => { try { await admin.storage.from(COVER_BUCKET).remove([path]); } catch { /* best effort */ } };
  const size = Number(object.metadata?.size ?? 0);
  if (!Number.isFinite(size) || size <= 0) { await drop(); return answer({ error: 'That upload arrived empty. Nothing has been saved.' }, 400); }
  if (size > MAX_COVER_BYTES) { await drop(); return answer({ error: `That file is ${megabytesOf(size)} MB. A cover can be up to ${MAX_COVER_MB} MB. It has not been saved.` }, 413); }
  // What storage says the file is, where it says. A file sent as one
  // kind under another kind's name is not kept.
  const stored = object.metadata?.mimetype ? coverKindOfType(object.metadata.mimetype) : coverKindOfUrl(path);
  if (!stored || stored !== coverKindOfUrl(path)) { await drop(); return answer({ error: 'That file is not the picture or video it said it was. It has not been saved.' }, 400); }

  const url = coverPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, path);
  return answer({ ok: true, clip: { url, kind: stored, size } });
}
