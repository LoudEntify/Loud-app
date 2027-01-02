// POST /api/clips — cut a clip out of one of your own recordings.
//
// Who may call it: the signed-in artist, for a recording they own. The
// new file goes in that artist's own clips folder and only this route
// writes the row, so a row can never point at somebody else's file.
import { NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import ffmpeg from 'ffmpeg-static';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../lib/verifyArtistAuth';
import { limited } from '../../../lib/apiGuard';
import { checkClipRequest, clipPath, ffmpegArgs, didNotSave } from '../../../lib/clips';

export const runtime = 'nodejs';
export const maxDuration = 60;
const BUCKET = process.env.LIVEKIT_S3_BUCKET || 'recordings';
const UUID = /^[0-9a-f-]{36}$/i;

const run = (args) => new Promise((resolve, reject) => {
  execFile(ffmpeg, args, { timeout: 45000 }, (err, _out, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve()));
});

export async function POST(request) {
  const auth = await verifyArtistAuth(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const admin = getSupabaseAdmin();
  const stop = await limited(admin, 'clip_cut', { userId: auth.user.id });
  if (stop) return stop;

  const body = await request.json().catch(() => null);
  if (!UUID.test(body?.recordingId || '')) return NextResponse.json({ error: 'Choose a recording first.' }, { status: 400 });
  const { data: rec } = await admin.from('recordings')
    .select('id, show_id, artist_id, storage_path, duration_ms, size_bytes, ended_reason')
    .eq('id', body.recordingId).eq('artist_id', auth.user.id).maybeSingle();
  if (!rec) return NextResponse.json({ error: 'That recording is not there any more.' }, { status: 404 });
  if (didNotSave(rec)) return NextResponse.json({ error: 'This recording did not save, so there is nothing to cut.' }, { status: 409 });

  const ask = checkClipRequest(body, rec.duration_ms);
  if (ask.error) return NextResponse.json({ error: ask.error }, { status: 400 });

  const { data: signed, error: signErr } = await admin.storage.from(BUCKET).createSignedUrl(rec.storage_path, 300);
  if (signErr || !signed?.signedUrl) return NextResponse.json({ error: 'We could not open that recording. Try again.' }, { status: 502 });

  const id = randomUUID();
  const output = join(tmpdir(), `${id}.mp4`);
  const path = clipPath(auth.user.id, id);
  try {
    await run(ffmpegArgs({ input: signed.signedUrl, startMs: ask.startMs, endMs: ask.endMs, sound: ask.sound, output }));
    if (!(await stat(output)).size) throw new Error('empty clip');
    const { error: upErr } = await admin.storage.from(BUCKET).upload(path, await readFile(output), { contentType: 'video/mp4' });
    if (upErr) throw upErr;
  } catch (e) {
    // The signed address is in ffmpeg's messages: keep it out of the log.
    console.error('[clips] cut failed:', String(e?.message || e).replace(/https?:\/\/\S+/g, '[link]').slice(0, 400));
    return NextResponse.json({ error: 'We could not cut that clip. Try a shorter one.' }, { status: 500 });
  } finally {
    await rm(output, { force: true });
  }

  const { data: clip, error } = await admin.from('clips').insert({
    id, recording_id: rec.id, show_id: rec.show_id, artist_id: auth.user.id,
    title: ask.title, start_ms: ask.startMs, end_ms: ask.endMs, storage_path: path, visibility: ask.visibility,
  }).select('id, title, start_ms, end_ms, visibility, recording_id, show_id, artist_id, created_at').single();
  if (error) {
    await admin.storage.from(BUCKET).remove([path]);
    return NextResponse.json({ error: 'We could not save that clip. Try again.' }, { status: 500 });
  }
  return NextResponse.json({ clip });
}
