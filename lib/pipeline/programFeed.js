// lib/pipeline/programFeed.js — the way the final product reaches viewers.
//
// lib/player/feedRules.js says what a viewer receives and why. This is
// the plumbing on the server: a LiveKit INGRESS in the audience room.
// An ingress is an address a stream can be sent to; whatever arrives is
// published into its room as one participant. The recorder that composes
// the show (lib/pipeline/livekitEgress.js) already knows how to send its
// picture to an address: that is how a show went to YouTube. Here the
// address is LiveKit's own, so the picture comes back as a stream
// viewers can watch with the player they already have, a few seconds
// behind the stage instead of the twenty or more YouTube was.
//
// Server only. The address and its key are a secret (anyone holding them
// could publish as the show): never logged, never returned to a browser.
import { IngressClient } from 'livekit-server-sdk';
import {
  IngressInput, IngressVideoOptions, IngressVideoEncodingOptions, IngressAudioOptions, IngressAudioEncodingPreset, TrackSource, VideoCodec, VideoQuality, VideoLayer,
} from '@livekit/protocol';
import { toHttpUrl } from './livekitEgress.js';
import { audienceRoomOf, programIdentityFor } from '../player/feedRules.js';

// ── WHERE THE PAGE THAT COMPOSES THE SHOW IS ──────────────────
// LiveKit's recorder loads our page (/egress/program) in a browser of
// its own, from a public address. The pilot's page is loaded from
// EGRESS_TEMPLATE_BASE_URL, which docs/NEEDS_KOREY.md had set to the
// live site for every environment. The live site does not have the new
// page until this is promoted, and a recorder sent to a page that is
// not there records nothing at all: the recording would be lost along
// with the final product.
//
// So before the page is used it is asked for, at each address this
// deployment might be reached on, and the first that answers with the
// page is the one the recorder is sent to. If none does, there is no
// final product for that show, the recording is made the way it was,
// and the audit log says which addresses were tried.
export const PROGRAM_PAGE_TITLE = 'Programme · Loudentify';   // app/egress/program/page.js
const clean = (u) => String(u || '').trim().replace(/\/+$/, '');
const withScheme = (host) => (host ? (/^https?:\/\//.test(host) ? host : `https://${host}`) : '');

/** The addresses to try, most specific first. */
export function programTemplateCandidates(env = process.env) {
  const own = env.VERCEL_ENV === 'production' ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_BRANCH_URL;
  const list = [env.PROGRAM_TEMPLATE_BASE_URL, env.SITE_URL, env.NEXT_PUBLIC_SITE_URL, withScheme(own), env.EGRESS_TEMPLATE_BASE_URL].map(clean).filter(Boolean);
  return [...new Set(list)];
}

const found = new Map(); // candidates joined -> { at, base }
const FOUND_FOR_MS = 10 * 60 * 1000;
const NOT_FOUND_FOR_MS = 60 * 1000;

/**
 * The address the programme page really answers at, or null.
 * @returns { base, tried: [{ base, status }] }
 */
export async function findProgramTemplate({ env = process.env, fetcher = globalThis.fetch, now = Date.now() } = {}) {
  const candidates = programTemplateCandidates(env);
  const key = candidates.join('|');
  const had = found.get(key);
  if (had && now - had.at < (had.base ? FOUND_FOR_MS : NOT_FOUND_FOR_MS)) return { base: had.base, tried: had.tried, remembered: true };
  const tried = [];
  let base = null;
  for (const candidate of candidates) {
    let status = 'no answer';
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 4000) : null;
      const res = await fetcher(`${candidate}/egress/program`, { method: 'GET', redirect: 'manual', signal: ctl?.signal, headers: { accept: 'text/html' } });
      const text = res.ok ? await res.text() : '';
      if (timer) clearTimeout(timer);
      status = res.ok ? (text.includes(PROGRAM_PAGE_TITLE) ? 'ok' : 'another page') : String(res.status);
    } catch (e) { status = e?.name === 'AbortError' ? 'too slow' : 'no answer'; }
    tried.push({ base: candidate, status });
    if (status === 'ok') { base = candidate; break; }
  }
  found.set(key, { at: now, base, tried });
  return { base, tried };
}

export function ingressClientFor(env = process.env) {
  if (!env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET || !env.LIVEKIT_URL) return null;
  return new IngressClient(toHttpUrl(env.LIVEKIT_URL), env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
}

// ── HOW THE FINAL PRODUCT IS PASSED ON TO VIEWERS ─────────────
// LiveKit re-encodes whatever arrives at an ingress before it publishes
// it. Left to its defaults that is a 720p landscape preset and audio
// settings chosen for speech, and nothing in LiveKit's documentation
// says what a preset does with a picture held upright. So it is told:
// the show's own shape at full size, a half-size copy for a viewer on a
// poor connection (LiveKit sends each viewer the one their connection
// can carry), and stereo sound at the music setting. This is a music
// show.
export function programEncoding(frame) {
  const w = Number(frame?.w) > 0 ? Math.round(frame.w) : 1080;
  const h = Number(frame?.h) > 0 ? Math.round(frame.h) : 1920;
  const half = (n) => Math.round(n / 4) * 2;   // half, kept even: encoders refuse odd sizes
  return {
    video: new IngressVideoOptions({
      name: 'programme',
      source: TrackSource.CAMERA,
      encodingOptions: { case: 'options', value: new IngressVideoEncodingOptions({
        videoCodec: VideoCodec.H264_BASELINE,
        frameRate: 30,
        layers: [
          new VideoLayer({ quality: VideoQuality.HIGH, width: w, height: h, bitrate: 4500000 }),
          new VideoLayer({ quality: VideoQuality.MEDIUM, width: half(w), height: half(h), bitrate: 1200000 }),
        ],
      }) },
    }),
    audio: new IngressAudioOptions({
      name: 'programme-sound',
      source: TrackSource.MICROPHONE,
      encodingOptions: { case: 'preset', value: IngressAudioEncodingPreset.OPUS_STEREO_96KBPS },
    }),
  };
}

/**
 * The address to send a show's final product to, made if it is not
 * there. One per show: a second go-live, or a retry after a slow
 * answer, gets the same one back.
 *
 * @returns { ingestUrl, streamKey, ingressId, room } or null when it could not be made
 */
export async function ensureProgramTarget({ room, frame = null, client = ingressClientFor(), template = findProgramTemplate } = {}) {
  if (!client || !room) return null;
  // No page to compose it, no address: the show is recorded as before.
  const page = template ? await template() : { base: null, tried: [] };
  if (template && !page.base) {
    throw new Error(`the page that composes the show did not answer (${page.tried.map((t) => `${t.base.replace(/^https?:\/\//, '')}: ${t.status}`).join('; ') || 'no address to try'})`.slice(0, 200));
  }
  const audience = audienceRoomOf(room);
  const identity = programIdentityFor(room);
  const existing = (await client.listIngress({ roomName: audience }).catch(() => [])) || [];
  let info = existing.find((i) => i.participantIdentity === identity && i.url && i.streamKey) || null;
  // 'kept': one made earlier for this show. 'set': made now with the
  // settings above. 'default': LiveKit would not take those settings, so
  // it was made with LiveKit's own: a final product at lower quality is
  // still the final product.
  let encoding = 'kept';
  if (!info) {
    const basics = { name: `programme ${room}`.slice(0, 60), roomName: audience, participantIdentity: identity, participantName: 'Programme' };
    try {
      info = await client.createIngress(IngressInput.RTMP_INPUT, { ...basics, ...programEncoding(frame) });
      encoding = 'set';
    } catch {
      info = await client.createIngress(IngressInput.RTMP_INPUT, basics);
      encoding = 'default';
    }
  }
  if (!info?.url || !info?.streamKey) return null;
  return { ingestUrl: info.url, streamKey: info.streamKey, ingressId: info.ingressId, room: audience, templateBase: page.base, encoding };
}

/** Take a show's address away when the show ends. Never throws: an address left behind costs nothing while nothing is sent to it. */
export async function dropProgramTarget({ room, client = ingressClientFor() } = {}) {
  if (!client || !room) return { removed: 0 };
  let removed = 0;
  try {
    const identity = programIdentityFor(room);
    const list = (await client.listIngress({ roomName: audienceRoomOf(room) })) || [];
    for (const i of list) {
      if (i.participantIdentity !== identity) continue;
      try { await client.deleteIngress(i.ingressId); removed += 1; } catch { /* gone already */ }
    }
  } catch { /* could not be listed: left for LiveKit to expire */ }
  return { removed };
}
