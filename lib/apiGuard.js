// lib/apiGuard.js — the answer a route gives when a caller is over a limit.
import { NextResponse } from 'next/server';
import { overLimit } from './rateLimit';

/**
 * `const stop = await limited(admin, 'booking', { userId }); if (stop) return stop;`
 * Names and numbers are in lib/rateLimit.js LIMITS.
 */
export async function limited(admin, name, who = {}) {
  const over = await overLimit(admin, name, who);
  if (!over) return null;
  return NextResponse.json({ error: over.error }, { status: 429, headers: { 'retry-after': String(over.retryAfterSec) } });
}
