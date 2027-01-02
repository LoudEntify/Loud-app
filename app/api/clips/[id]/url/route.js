// GET /api/clips/[id]/url — an address to play or download a clip.
//
// Who may call it: anyone for a public clip; only its artist for a
// private one. Same rule as recordings, checked here on the server.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../lib/verifyArtistAuth';
import { rateLimit, clientKey } from '../../../../../lib/rateLimit';
import { isOwnClipPath } from '../../../../../lib/clips';

const TTL_SECONDS = 3600;
const BUCKET = process.env.LIVEKIT_S3_BUCKET || 'recordings';

export async function GET(request, { params }) {
  if (!rateLimit(clientKey(request, 'clip-url'), { limit: 240, windowMs: 60000 }).ok) {
    return NextResponse.json({ error: 'Rate limited' }, { status: 429 });
  }
  const admin = getSupabaseAdmin();
  const { data: clip } = await admin.from('clips').select('id, artist_id, storage_path, visibility').eq('id', params.id).maybeSingle();
  if (!clip || !isOwnClipPath(clip.storage_path, clip.artist_id)) return NextResponse.json({ error: 'Clip not found' }, { status: 404 });
  if (clip.visibility !== 'public') {
    const auth = await verifyArtistAuth(request);
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
    if (auth.user.id !== clip.artist_id) return NextResponse.json({ error: 'The artist keeps this one private.' }, { status: 403 });
  }
  const { data: signed, error } = await admin.storage.from(BUCKET).createSignedUrl(clip.storage_path, TTL_SECONDS);
  if (error || !signed?.signedUrl) return NextResponse.json({ error: 'This clip would not load.' }, { status: 500 });
  return NextResponse.json({ url: signed.signedUrl, expiresIn: TTL_SECONDS }, { headers: { 'cache-control': 'private, no-store' } });
}
