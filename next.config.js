const { resolveSupabaseBuildEnv } = require('./lib/supabaseBuildEnv.cjs');

// Staging deploys on Vercel (Preview, branch `staging`) get their Supabase
// URL/anon key from the branch-scoped STAGING_SUPABASE_URL /
// STAGING_SUPABASE_PUBLISHABLE_KEY variables, overriding the pilot's
// NEXT_PUBLIC_* values that Vercel also applies to Preview. Everywhere
// else `supabase.env` is {} and the config is exactly what it was before.
// This throws -- failing the build on purpose -- if a preview or staging
// build would point anywhere but the staging project. See
// lib/supabaseBuildEnv.cjs.
const supabase = resolveSupabaseBuildEnv(process.env);

if (supabase.override) {
  // Keep the build process's own environment consistent with what the
  // bundles will be compiled against, so anything that reads process.env
  // during the build (route handlers evaluated at build time, scripts
  // run with the same env) sees the staging values too.
  process.env.NEXT_PUBLIC_SUPABASE_URL = supabase.url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = supabase.anonKey;
  console.log(
    `[next.config] staging preview build: NEXT_PUBLIC_SUPABASE_URL/ANON_KEY taken from STAGING_SUPABASE_URL/STAGING_SUPABASE_PUBLISHABLE_KEY (${supabase.url})`
  );
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Universal links / app links: the files have no extension (Apple) or must
  // be JSON (Google); serve both as JSON (Phase 5, docs/NEEDS_KOREY.md).
  async headers() {
    return [
      // On every response (30 Dec 2026, docs/LAUNCH_CHECKLIST.md point 20).
      // HTTPS only, for two years, sub-domains too. Vercel already
      // redirects http to https; this tells the browser never to try http.
      // No other site may put ours in a frame. A file is what its
      // content-type says it is. Camera and microphone are ours to ask
      // for and nobody else's; location is never asked for.
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(self)' },
        ],
      },
      { source: '/.well-known/apple-app-site-association', headers: [{ key: 'content-type', value: 'application/json' }] },
      { source: '/.well-known/assetlinks.json', headers: [{ key: 'content-type', value: 'application/json' }] },
    ];
  },
  experimental: {
    optimizePackageImports: ['@phosphor-icons/react'],
    // The clip cutter is a program file: left out of the bundle, carried with the route.
    serverComponentsExternalPackages: ['ffmpeg-static'],
    outputFileTracingIncludes: { '/api/clips': ['./node_modules/ffmpeg-static/**'] },
  },
  ...(supabase.override ? { env: supabase.env } : {}),
};

module.exports = nextConfig;
