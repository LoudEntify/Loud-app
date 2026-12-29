// Where the recorder is told to put its files, checked against where
// this site looks for them.
//
// ── WHY THIS EXISTS (24 Dec) ───────────────────────────────────
// Two shows on staging, one before and one after the Supabase plan was
// upgraded and the file size limit set to 20 GB, ended the same way:
// LiveKit recorded the show and its upload was refused, "S3 upload
// failed: 413 EntityTooLarge". After the second, the staging project's
// own logs were read for the minutes of both uploads. Its storage
// service had not received one upload request from LiveKit, on either
// night, and no file from LiveKit has ever been written to it.
//
// So the refusal did not come from the project this site reads. The
// recorder's storage variables (LIVEKIT_S3_*) are older than staging:
// they were set for the pilot, and nothing ever checked them. The
// site's own Supabase address is guarded at build time
// (lib/supabaseBuildEnv.cjs); the recorder's was not. A recorder that
// writes into one project while the site looks in another can never
// produce a recording, and it puts a test show's pictures in a project
// they do not belong in.
//
// This file compares the two and says which case holds. It reads
// addresses only. It never reads, returns or logs a key.
//
//   unset          no storage variables: nothing is recorded (as before)
//   same           the recorder writes to the project this site reads
//   other_project  the recorder writes to a different Supabase project
//   not_supabase   the recorder writes somewhere that is not Supabase
//                  Storage (the file check, which reads Supabase, will
//                  not find it; left alone, it is a choice somebody made)
//   unknown_site   this server does not know its own Supabase project
//
// ── WHICH PROJECT IS "THIS SITE'S"? (29 Dec) ───────────────────
// The first version of this file read NEXT_PUBLIC_SUPABASE_URL out of
// the running server's environment. On the staging deploy that
// variable is the PILOT's: Vercel applies it to every Preview, and the
// staging build replaces it at build time with STAGING_SUPABASE_URL
// (lib/supabaseBuildEnv.cjs, next.config.js `env`). That replacement is
// done on the words `process.env.NEXT_PUBLIC_SUPABASE_URL` in the
// source. A lookup through a variable (`env.NEXT_PUBLIC_SUPABASE_URL`)
// is not replaced and still gets the pilot's address.
//
// So once Korey had given the recorder keys for Staging (25 Dec), this
// file compared Staging with the pilot, called the right storage
// "another project", and withheld it. Two shows (25 and 29 Dec) went
// unrecorded because of this check and nothing else. Both health
// events read: recorderRef htepkxumrwtpbkahdric, siteRef
// jwnzhlfhwznatkrgsrqc.
//
// The site's address is now worked out twice over, either of which is
// right on its own:
//   1. by the same rule the build uses (isStagingPreviewBuild, imported
//      from lib/supabaseBuildEnv.cjs so the two cannot drift): on the
//      staging deploy it is STAGING_SUPABASE_URL;
//   2. from the literal `process.env.NEXT_PUBLIC_SUPABASE_URL` below,
//      which is what the build compiles every other server file
//      against (lib/supabaseAdmin.js reads it the same way).
// Do not "tidy" the literal into a lookup through `env`.

import buildEnv from '../supabaseBuildEnv.cjs';

// A literal, on purpose: Next replaces these exact words at build time.
const BUILT_SITE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

/**
 * The Supabase address this site itself reads and writes. For the
 * running server (`env` is process.env) that is what the build was
 * compiled against, not the raw variable.
 */
export function siteSupabaseUrl(env = process.env) {
  if (buildEnv.isStagingPreviewBuild(env) && env.STAGING_SUPABASE_URL) return String(env.STAGING_SUPABASE_URL);
  if (env === process.env && BUILT_SITE_URL) return String(BUILT_SITE_URL);
  return String(env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '');
}

const SUPABASE_HOST = /^([a-z0-9]{12,40})(?:\.storage)?\.supabase\.(?:co|in|net|red)$/i;

/** The project ref in a Supabase address, or null when it is not one. Pure. */
export function supabaseRefOf(url) {
  try {
    const host = new URL(/^[a-z]+:\/\//i.test(String(url)) ? String(url) : `https://${url}`).hostname;
    const m = SUPABASE_HOST.exec(host);
    return m ? m[1].toLowerCase() : null;
  } catch { return null; }
}

const hostOf = (url) => { try { return new URL(/^[a-z]+:\/\//i.test(String(url)) ? String(url) : `https://${url}`).hostname.toLowerCase(); } catch { return null; } };

/**
 * Pure. → { state, recorderRef, siteRef, host, bucket }
 * `host` is the recorder's storage host, never more of the address than that.
 */
export function recorderStorage(env = process.env) {
  const { LIVEKIT_S3_ACCESS_KEY: a, LIVEKIT_S3_SECRET: s, LIVEKIT_S3_ENDPOINT: endpoint, LIVEKIT_S3_REGION: r, LIVEKIT_S3_BUCKET: bucket } = env;
  const siteRef = supabaseRefOf(siteSupabaseUrl(env));
  const base = { recorderRef: null, siteRef, host: null, bucket: bucket || null };
  if (!a || !s || !endpoint || !r || !bucket) return { state: 'unset', ...base };
  const host = hostOf(endpoint);
  const recorderRef = supabaseRefOf(endpoint);
  if (!recorderRef) return { state: 'not_supabase', ...base, host };
  if (!siteRef) return { state: 'unknown_site', ...base, recorderRef, host };
  return { state: recorderRef === siteRef ? 'same' : 'other_project', ...base, recorderRef, host };
}

/**
 * May the recorder be handed this storage? Everything but the one case
 * known to be wrong: another Supabase project than the site's own.
 */
export const recorderStorageUsable = (env = process.env) => recorderStorage(env).state !== 'other_project';

/** What to write down about it: addresses only. */
export function recorderStorageNote(env = process.env) {
  const { state, recorderRef, siteRef, host, bucket } = recorderStorage(env);
  return { state, recorderRef, siteRef, host, bucket };
}

/** One plain sentence for the person who set the variables, or null when there is nothing to say. */
export function recorderStorageLine(note) {
  if (note?.state !== 'other_project') return null;
  return `The recorder is set to save into a different Supabase project (${note.recorderRef}) than the one this site uses (${note.siteRef}), so a recording can never arrive here.`;
}
