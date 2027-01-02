// DELETE /api/clips/[id] — the artist removes their own clip, file and row.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../lib/verifyArtistAuth';
import { isOwnClipPath } from '../../../../lib/clips';

const BUCKET = process.env.LIVEKIT_S3_BUCKET || 'recordings';

export async function DELETE(request, { params }) {
  const auth = await verifyArtistAuth(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const admin = getSupabaseAdmin();
  const { data: clip } = await admin.from('clips').select('id, artist_id, storage_path').eq('id', params.id).eq('artist_id', auth.user.id).maybeSingle();
  if (!clip) return NextResponse.json({ error: 'Clip not found' }, { status: 404 });
  if (isOwnClipPath(clip.storage_path, auth.user.id)) await admin.storage.from(BUCKET).remove([clip.storage_path]);
  const { error } = await admin.from('clips').delete().eq('id', clip.id);
  if (error) return NextResponse.json({ error: 'That did not delete. Try again.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
