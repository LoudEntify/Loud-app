// lib/accountForm.js — the small rules behind the sign-in and sign-up
// form (components/Auth.jsx). The form's look is the live site's; the
// account rules are staging's (lib/signupRules.js). These are the joins
// between the two. Pure, so the form and the tests read the same answers.

/**
 * The live site asks for one FULL NAME. The server stores a first name
 * and a last name. The first word is the first name; everything after
 * it is the last. One word is a first name with no last name, which the
 * server accepts.
 */
export function splitFullName(full) {
  const words = String(full || '').trim().split(/\s+/).filter(Boolean);
  return { firstName: words[0] || '', lastName: words.slice(1).join(' ') };
}

// What the form says for each thing the rules can refuse, in the order
// the fields are on the page, in the live site's voice (a sentence, with
// "please"). The rules' own messages are written for a label under a
// field, which this form does not have.
const SAY = [
  ['firstName', 'Please enter your full name.'],
  ['name', 'That name is too long. Please shorten it.'],
  ['username', null],          // the rule's own sentence says what is wrong with it
  ['dateOfBirth', 'Please enter a valid date of birth. You must be 18 or over.'],
  ['country', 'Please select your country.'],
  ['email', 'Please enter a valid email address.'],
  ['password', 'Please choose a password of at least 8 characters.'],
  ['acceptTerms', 'Please confirm you are 18 or over and agree to the Terms and Community Guidelines.'],
  ['role', 'Please choose fan or artist.'],
  ['form', null],
];

/** One sentence for the first thing wrong, or '' when nothing is. */
export function firstSignupError(errors) {
  if (!errors || typeof errors !== 'object') return '';
  for (const [key, sentence] of SAY) if (errors[key]) return sentence || String(errors[key]);
  const other = Object.values(errors).find((v) => typeof v === 'string' && v);
  return other || '';
}

/** A place on this site to go back to, or '' for anything else (another site, a script). */
export function safeNext(value) {
  const v = String(value || '');
  return v.startsWith('/') && !v.startsWith('//') && !/[\\\r\n]/.test(v) ? v : '';
}

/** Where someone goes once signed in: where they were headed, or their dashboard. */
export function afterSignIn(next) {
  return safeNext(next) || '/dashboard';
}

/**
 * Where a new account goes: through the short welcome for its kind (an
 * artist's is longer: it sets up the stage name and the first show),
 * and from there on to where they were headed, or their dashboard.
 */
export function afterSignUp(role, next) {
  const then = encodeURIComponent(afterSignIn(next));
  return role === 'artist' ? `/artist/onboarding?next=${then}` : `/onboarding?next=${then}`;
}
