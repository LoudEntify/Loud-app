// A new profile picture, from the phone's gallery to the `avatars` bucket.
//
// The same bucket, path and public address as the website's uploadAvatar
// (lib/supabaseAuth.js): {user id}/avatar, overwritten in place, with a
// version on the end of the address so nobody is shown the old one from
// their cache. The bucket's own policies let a person write only inside
// their own folder.
import { File } from 'expo-file-system';
import { supabase } from './session';

const MAX_BYTES = 5 * 1024 * 1024;

let ImagePicker = null;
try { ImagePicker = require('expo-image-picker'); } catch { /* a build from before 1 January 2027 */ }

export const canPickPicture = Boolean(ImagePicker);

/** Open the gallery and crop to a square. Null when they back out. */
export async function pickPicture() {
  if (!ImagePicker) return null;
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
  return res.canceled ? null : res.assets?.[0] || null;
}

/** Returns { url } or { error: 'a sentence' }. Never throws. */
export async function uploadPicture(userId, asset) {
  try {
    const bytes = await new File(asset.uri).arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) return { error: 'That picture is over 5 MB. Pick a smaller one.' };
    const path = `${userId}/avatar`;
    const sb = supabase();
    const { error } = await sb.storage.from('avatars').upload(path, bytes, { upsert: true, cacheControl: '3600', contentType: asset.mimeType || 'image/jpeg' });
    if (error) return { error: 'The picture did not upload. Try again.' };
    const { data } = sb.storage.from('avatars').getPublicUrl(path);
    return { url: `${data.publicUrl}?v=${Date.now()}` };
  } catch {
    return { error: 'The picture did not upload. Check your connection and try again.' };
  }
}
