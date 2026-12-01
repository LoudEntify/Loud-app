// POST /api/artist/cover/upload-url — step one of putting a cover on a
// show: a picture or a short video, up to 50 MB (lib/showCover.js).
//
// The same three steps as a backing track (app/api/tracks): the server
// signs an address, the phone sends the file straight to storage, and
// /register confirms what landed. The file never passes through this
// server.
//
// Who: a signed-in artist. The address is in their own folder and is
// chosen here, never by the caller.
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../lib/correlation';
import { rateLimit, clientKey } from '../../../../../lib/rateLimit';
import { COVER_BUCKET, checkCover, coverObjectPath } from '../../../../../lib/showCover';

const SIGNED_UPLOAD_TTL_SECONDS = 60 * 30;

export async function POST(request) {
  const cid = correlationFrom(request);
  const answer = (body, status = 200) => withCorrelation(NextResponse.json(body, { status }), cid);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return answer({ error: auth.error }, auth.status);
  const gate = rateLimit(clientKey(request, 'cover-upload'), { limit: 20, windowMs: 10 * 60000 });
  if (!gate.ok) return answer({ error: 'Too many uploads in a short time. Try again in a few minutes.' }, 429);

  const body = await request.json().catch(() => ({}));
  const contentType = String(body.contentType || '');
  const check = checkCover({ contentType, size: body.size });
  if (!check.ok) return answer({ error: check.error }, /MB/.test(check.error) ? 413 : 400);

  const path = coverObjectPath(auth.user.id, contentType, randomUUID());
  const { data: signed, error } = await getSupabaseAdmin().storage.from(COVER_BUCKET).createSignedUploadUrl(path, { expiresIn: SIGNED_UPLOAD_TTL_SECONDS });
  if (error || !signed) {
    // A missing bucket is a setup fault on this environment, not
    // something a different file would fix, so it says so by name.
    if (/bucket not found/i.test(error?.message || '')) {
      console.error(`[cover/upload-url] ${cid} storage bucket "${COVER_BUCKET}" does not exist`);
      return answer({ error: `Covers are not set up on this server yet: the storage bucket "${COVER_BUCKET}" is missing.` }, 503);
    }
    console.error('[cover/upload-url]', cid, error);
    return answer({ error: 'We could not start that upload. Try again.' }, 500);
  }
  return answer({ path, token: signed.token, signedUrl: signed.signedUrl, contentType, kind: check.kind });
}
