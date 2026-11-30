// Uploading a file from the phone.
//
// ── WHAT WAS MISSING ──────────────────────────────────────────
// Studio Library listed and deleted and could not upload. The board's
// "Upload B-roll" button was deliberately not drawn, because picking a
// file needed a document picker this build did not carry and a button
// that opens nothing is the thing the rebuild existed to remove. So
// every clip and every backing track had to come from the website, and
// an artist standing in a venue with a phone could not add one.
//
// ── THE SHAPE, WHICH IS THE WEB'S ─────────────────────────────
// Three steps, the same three lib/brollUpload.js uses, through the same
// routes:
//
//   1. ask the server for a signed upload URL        (small JSON)
//   2. PUT the file straight to storage              (the big transfer)
//   3. ask the server to register it                 (small JSON)
//
// The middle step never touches our server, so a 100MB clip does not go
// through a serverless function — that is why the web does it this way,
// and copying the shape means one storage layout and one set of quota
// rules rather than a second definition of "your clips".
//
// ── WHY XHR AND NOT fetch ─────────────────────────────────────
// Same reason the web gives: fetch has no upload progress event, so a
// long upload can only ever be a spinner. React Native's XMLHttpRequest
// supports upload.onprogress and takes a { uri } file object directly,
// which is also the only way to send a content:// URI without reading
// the whole file into memory first.
//
// ── WHERE THE DECISIONS ARE ───────────────────────────────────
// In ./uploadFlow.js, which touches nothing and is tested. This file is
// the picker, the transfer and the wiring. The file's SHA-256 comes from
// ./fileHash.js; it used to be computed here by a call that this
// version of Expo throws on, so every backing-track upload from the
// phone failed before it had sent a byte.
//
// Every failure is named. The bug the web version replaced did not
// error, it hung; a timeout turns a dead transfer into a stated failure
// at a known moment instead of a spinner nobody can explain.
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { api } from './api';
import { SUPABASE_URL } from './config';
import { sha256OfFile } from './fileHash';
import { KIND, absoluteUploadUrl, createUploader } from './uploadFlow';

export { KIND, absoluteUploadUrl, sha256OfFile };

const UPLOAD_TIMEOUT_MS = 15 * 60 * 1000;

/** Open the picker. Returns the chosen file, or null if they backed out. */
export async function pickFile(kind) {
  const spec = KIND[kind];
  const res = await DocumentPicker.getDocumentAsync({
    type: spec.type,
    // Copied into the app's own cache: the picker otherwise hands back a
    // content:// address that only lives as long as the picker's grant,
    // and the hash and the transfer both need to read it afterwards.
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled) return null;
  const f = res.assets?.[0];
  if (!f?.uri) return null;
  return { uri: f.uri, name: f.name || `${kind}-${Date.now()}`, size: Number(f.size) || 0, mimeType: f.mimeType || spec.type[0] };
}

/** The PUT, with progress. Resolves on 2xx and rejects with a sentence otherwise. */
function putFile({ url, file, contentType, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    if (contentType) xhr.setRequestHeader('content-type', contentType);
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      // Storage answers with a body worth reading; a bare status is how
      // an upload becomes unexplainable.
      else reject(new Error(`Storage refused the file (${xhr.status}). ${String(xhr.responseText || '').slice(0, 160)}`));
    };
    xhr.onerror = () => reject(new Error('The connection dropped while uploading. Try again on a better signal.'));
    xhr.ontimeout = () => reject(new Error('That upload stalled and was stopped. Try again on a better connection.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    // React Native sends { uri, name, type } without reading the file
    // into memory, which is what makes a 100 MB clip possible at all.
    xhr.send({ uri: file.uri, name: file.name, type: contentType });
  });
}

/**
 * Hash, sign, transfer, register — ./uploadFlow.js, with the phone's
 * real parts handed in.
 *
 * Returns { ok, clip } or { ok: false, error } — never throws.
 */
export function uploadFile({ kind, file, accessToken, onProgress }) {
  const upload = createUploader({
    api: (path, { method, body }) => api(path, { method, accessToken, body }),
    hashFile: sha256OfFile,
    putFile,
    storageRoot: SUPABASE_URL || '',
    sizeOf: (uri) => new File(uri).size,
  });
  return upload({ kind, file, onProgress });
}
