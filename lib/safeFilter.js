// lib/safeFilter.js — text a person typed, made safe to put in a
// PostgREST filter.
//
// supabase-js builds .or() from a string: "a.ilike.%x%,b.ilike.%x%".
// Commas, brackets and dots mean something in that string. A search box
// that pastes its text straight in lets the searcher add conditions of
// their own ("x%,email.ilike.%@gmail.com"), and with the service-role
// client those conditions can read columns the reply never shows, one
// yes-or-no answer at a time. Found on 30 Dec 2026 in three searches.
//
// So: the wildcards a person could type are removed (the search adds its
// own), and the value is sent inside double quotes, where PostgREST reads
// every character as text. Only a backslash and a double quote need
// escaping in there.

/** What the person typed, as plain search text: no wildcards, bounded. */
export function plainTerm(text, max = 60) {
  return String(text ?? '').replace(/[%_*\\]/g, ' ').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * One exact value, quoted for a PostgREST filter: `col.eq.${eqValue(x)}`.
 * For text that is not a uuid the server made, such as an email address.
 */
export function eqValue(text) {
  return `"${String(text ?? '').replace(/[\u0000-\u001f]/g, '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** `"%term%"`, quoted for a PostgREST filter value. Empty text gives null. */
export function containsValue(text, max = 60) {
  const term = plainTerm(text, max);
  if (!term) return null;
  return `"%${term.replace(/"/g, '\\"')}%"`;
}

/**
 * An .or() string that asks "does any of these columns contain the text".
 * Column names are the caller's own constants, never a person's text.
 * @returns {string|null} null when there is nothing to search for
 */
export function containsAny(columns, text, max = 60) {
  const value = containsValue(text, max);
  if (!value) return null;
  for (const c of columns) if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`containsAny: not a column name: ${c}`);
  return columns.map((c) => `${c}.ilike.${value}`).join(',');
}
