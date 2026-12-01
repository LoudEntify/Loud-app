// Stand-ins for the picker and the transfer, steered from the test.
const P = () => (globalThis.__phone || {});
export async function pickFile(kind) {
  (P().calls || []).push(['pick', kind]);
  return P().pick === undefined ? { uri: 'file:///promo.mp4', name: 'promo.mp4', size: 8 * 1024 * 1024, mimeType: 'video/mp4' } : P().pick;
}
export async function uploadFile({ kind, file, onProgress }) {
  (P().calls || []).push(['upload', kind, file?.name]);
  onProgress?.(0.4);
  await new Promise((r) => setTimeout(r, 150));
  onProgress?.(1);
  if (P().uploadFails) return { ok: false, error: 'The connection dropped while uploading. Try again on a better signal.' };
  const video = /^video\//.test(file?.mimeType || '');
  return { ok: true, clip: { url: `https://abc.supabase.co/storage/v1/object/public/show-covers/u1/cover.${video ? 'mp4' : 'jpg'}`, kind: video ? 'video' : 'picture' } };
}
