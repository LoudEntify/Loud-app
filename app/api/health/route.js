// GET /api/health — is the site alive, and can it reach its database?
//
// docs/LAUNCH_CHECKLIST.md point 31. Asked every 15 minutes by the
// `watch` workflow, which opens an issue when it stops answering.
//
// AUTH MODEL: public, on purpose. It says two words (ok or not) about
// two things (this server, the database) and the build it is running.
// It takes no input, reads one row id with a three-second limit, writes
// nothing, and is rate-limited per address. Why the database is not
// answering is never in the reply: that is for the server's own log.
import { NextResponse } from 'next/server';
import { rateLimit, clientKey } from '../../../lib/rateLimit';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';

export const dynamic = 'force-dynamic';
const DB_LIMIT_MS = 3000;

async function databaseAnswers() {
  try {
    const { error } = await getSupabaseAdmin().from('shows').select('id').limit(1).abortSignal(AbortSignal.timeout(DB_LIMIT_MS));
    if (error) console.error('[health] database did not answer:', error.message);
    return !error;
  } catch (e) {
    console.error('[health] database did not answer:', e?.name || 'error');
    return false;
  }
}

export async function GET(request) {
  const limit = rateLimit(clientKey(request, 'health'), { limit: 30, windowMs: 60000 });
  if (!limit.ok) return NextResponse.json({ ok: false, error: 'Too many checks. Try again in a minute.' }, { status: 429, headers: { 'retry-after': String(limit.retryAfterSec), 'Cache-Control': 'no-store' } });
  const database = await databaseAnswers();
  const body = { ok: database, app: true, database, build: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || null, at: new Date().toISOString() };
  return NextResponse.json(body, { status: database ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
