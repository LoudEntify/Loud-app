// Korey, 7 Dec: "copy the current look on loudentify.app to the staging
// web app. Every look and functionality."
//
// The second piece: signing in, creating an account and getting back in
// after a forgotten password. The pages and the form's look are the live
// site's. The rules for an account are staging's, which are stricter:
// the server makes the account, nobody under 18 gets one and their date
// is not kept, the Terms agreed to are recorded, and an artist's choice
// about training data is recorded as they made it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { splitFullName, firstSignupError, safeNext, afterSignIn, afterSignUp } from '../lib/accountForm.js';
import { validateSignup } from '../lib/signupRules.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Fingerprints of the files as they are on `main` at 67c0893.
const FROM_LIVE = {
  'components/AccountSignInPage.jsx': '0aab162a78e30a0e',
  'components/PasswordRecovery.jsx': 'a7935ead8c2735ef',
  'styles/auth-page.module.css': '1a5c21a16c2d5a23',
  'styles/Auth.module.css': '1406df3a0b03dae5',
  'app/auth/page.js': '8c2d3440c626f353',
  'app/auth/artist/page.js': 'c64bb2dc9fd1d393',
  'app/auth/fan/page.js': 'e4e66f452709cbdc',
  'app/forgot-password/page.js': '20124859d447e53b',
  'app/reset-password/page.js': '0c842d163aa955ab',
};

test('the sign-in pages, their layout and both stylesheets are the live site\'s, byte for byte', () => {
  for (const [file, want] of Object.entries(FROM_LIVE)) {
    const got = createHash('sha256').update(readFileSync(new URL(`../${file}`, import.meta.url))).digest('hex').slice(0, 16);
    assert.equal(got, want, `${file} is no longer the live site's file`);
  }
});

test('the form has the live site\'s fields, in its order, with its labels', () => {
  const form = read('components/Auth.jsx');
  const order = ['auth-full-name', 'auth-stage-name', 'auth-username', 'auth-dob', 'auth-country', 'auth-email', 'auth-password'];
  let at = -1;
  for (const id of order) { const next = form.indexOf(`id="${id}"`); assert.ok(next > at, `${id} is there, after the field before it`); at = next; }
  for (const words of ['FULL NAME', 'STAGE NAME', 'UNIQUE HANDLE', 'DATE OF BIRTH', 'COUNTRY', 'EMAIL ADDRESS', 'PASSWORD', 'I’m a fan', 'I’m an artist', 'Step inside →', 'Create your account →', 'Forgot password?']) assert.ok(form.includes(words), words);
  assert.match(form, /import styles from '\.\.\/styles\/Auth\.module\.css';/);
});

test('an account is made by the server, never by the browser talking to the sign-in service', () => {
  const form = read('components/Auth.jsx');
  assert.match(form, /api\('\/api\/viewer\/signup', \{ method: 'POST'/);
  assert.doesNotMatch(form, /auth\.signUp\(|signUp\(\{/, 'the browser does not create the account itself');
  assert.match(form, /termsVersion: TERMS_VERSION/, 'which Terms were agreed to goes with it');
  const submit = form.slice(form.indexOf('async function submit'));
  assert.ok(submit.indexOf('validateSignup(') < submit.indexOf("api('/api/viewer/signup'"), 'checked here first');
  assert.ok(submit.indexOf('if (v.underage)') < submit.indexOf("api('/api/viewer/signup'"), 'and a date under 18 stops before anything is sent');
  assert.match(form, /data-testid="under-age"/);
  assert.match(form, /setUnderage\(false\); setDateOfBirth\(''\);/, 'the date is cleared from the form, not kept');
});

test('every account agrees to the Terms, and an artist is asked about training data, on by default and theirs to switch off', () => {
  const form = read('components/Auth.jsx');
  assert.match(form, /data-testid="accept-terms"/);
  assert.match(form, /href="\/legal\/terms"/); assert.match(form, /href="\/legal\/community-guidelines"/);
  assert.match(form, /useState\(true\);\s*\n\s*const \[underage/, 'the training line starts ticked');
  assert.match(form, /signup && role === 'artist' && <label[^]*?data-testid="training-ok"/, 'and is shown to artists only');
  assert.match(form, /trainingDataOptOut: role === 'artist' \? !trainingOk : false/);
  assert.match(form, /Help the AI director learn from my shows\./, 'in the words staging already uses for it');
});

test('a wrong address and a wrong password get the same answer', () => {
  const form = read('components/Auth.jsx');
  assert.equal((form.match(/That email and password don’t match\./g) || []).length, 1);
  assert.doesNotMatch(form, /signInError\.message/, 'the sign-in service\'s own reason is not shown');
});

test('sign-up is open on staging: the live site\'s "join the waitlist" becomes "create an account"', () => {
  const form = read('components/Auth.jsx');
  assert.match(form, /withNext\(accountRole \? `\/signup\/\$\{accountRole\}` : '\/signup'\)\}>\{signup \? 'Sign in' : 'Create an account'\}/);
  for (const [file, want] of [['app/signup/page.js', /<AccountSignInPage mode="signup" \/>/], ['app/signup/artist/page.js', /<AccountSignInPage accountRole="artist" mode="signup" \/>/], ['app/signup/fan/page.js', /<AccountSignInPage accountRole="fan" mode="signup" \/>/], ['app/login/page.js', /<AccountSignInPage \/>/]]) assert.match(read(file), want, file);
  // The two screens these replace are gone, not left beside them.
  for (const gone of ['components/viewer/AuthPage.jsx', 'components/viewer/ForgotPasswordScreen.jsx']) assert.equal(existsSync(new URL(`../${gone}`, import.meta.url)), false, gone);
});

test('one FULL NAME box becomes the first and last name the server keeps', () => {
  assert.deepEqual(splitFullName('  Ama   Serwaa  Kofi '), { firstName: 'Ama', lastName: 'Serwaa Kofi' });
  assert.deepEqual(splitFullName('Kwame'), { firstName: 'Kwame', lastName: '' });
  assert.deepEqual(splitFullName(''), { firstName: '', lastName: '' });
  assert.deepEqual(splitFullName(null), { firstName: '', lastName: '' });
  // And what it makes passes the server's own rules.
  const v = validateSignup({ ...splitFullName('Ama Kofi'), role: 'viewer', username: 'ama_k', dateOfBirth: '1990-05-01', country: 'GB', email: 'ama@example.com', password: 'a-long-password', acceptTerms: true });
  assert.equal(v.ok, true);
  assert.equal(v.values.fullName, 'Ama Kofi');
});

test('the form says one thing at a time, in the order the fields are on the page', () => {
  const v = validateSignup({ role: 'viewer', firstName: '', username: 'x', dateOfBirth: 'nope', country: '', email: 'bad', password: 'short', acceptTerms: false });
  assert.equal(v.ok, false);
  assert.equal(firstSignupError(v.errors), 'Please enter your full name.');
  assert.equal(firstSignupError({ acceptTerms: 'x', email: 'y' }), 'Please enter a valid email address.', 'the email is above the Terms line');
  assert.match(firstSignupError({ acceptTerms: 'x' }), /Terms/);
  assert.equal(firstSignupError({ username: 'Usernames are 3 to 20 letters.' }), 'Usernames are 3 to 20 letters.', 'the rule\'s own sentence where it says more than we would');
  assert.equal(firstSignupError({ somethingNew: 'A new rule.' }), 'A new rule.', 'a rule added later is still said');
  for (const none of [null, undefined, {}, 'x']) assert.equal(firstSignupError(none), '');
});

test('after signing in a person goes where they were headed on this site, and nowhere else', () => {
  assert.equal(afterSignIn('/show/abc'), '/show/abc');
  assert.equal(afterSignIn(''), '/dashboard');
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil', 'javascript:alert(1)', '/ok\nSet-Cookie: x']) { assert.equal(safeNext(bad), ''); assert.equal(afterSignIn(bad), '/dashboard'); }
  assert.equal(afterSignUp('artist', ''), '/artist/onboarding?next=%2Fdashboard');
  assert.equal(afterSignUp('viewer', '/show/abc'), '/onboarding?next=%2Fshow%2Fabc');
  assert.equal(afterSignUp('viewer', 'https://evil.example'), '/onboarding?next=%2Fdashboard');
});
