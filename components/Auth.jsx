'use client';

// components/Auth.jsx — signing in and creating an account, in the live
// site's look.
//
// Korey, 7 Dec: "copy the current look on loudentify.app to the staging
// web app. Every look and functionality."
//
// The form below is the live site's (components/Auth.jsx on `main` at
// 67c0893): the same fields in the same order, the same class names from
// styles/Auth.module.css, the same words. What is under it is staging's,
// because staging's rules for an account are stricter than the live
// site's and are the ones that stand:
//
//   1. An account is made by the server (POST /api/viewer/signup), not by
//      the browser talking to Supabase. The server decides the age from
//      the date of birth, refuses anyone under 18 WITHOUT storing the
//      date, records which Terms were agreed to, records an artist's
//      choice about training data, and writes the audit entry
//      (lib/signupRules.js; docs/CLAUDE.md section 4).
//   2. So two lines are here that the live site's form does not have:
//      the Terms line every account agrees to, and for artists the
//      training-data line, on by default and theirs to switch off.
//   3. Sign-up is open. The live site sends "New to Loudentify?" to the
//      waitlist; here it goes to the sign-up form (DECISIONS, 7 Dec).
//
// The live site's one FULL NAME box is kept. The server wants a first
// name and a last name: the first word is the first name, the rest the
// last.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getSession, ensureProfile } from '../lib/supabaseAuth';
import { getSupabase } from '../lib/supabaseClient';
import { refreshProfile } from '../lib/useSession';
import { api } from '../lib/viewerApi';
import { track } from '../lib/telemetry';
import { validateSignup, validateUsername, normaliseUsername, TERMS_VERSION, MIN_AGE } from '../lib/signupRules';
import { splitFullName, firstSignupError, safeNext, afterSignIn, afterSignUp } from '../lib/accountForm';
import { countryOptions } from '../lib/countries';
import styles from '../styles/Auth.module.css';

export { MIN_AGE };

function message(error, fallback) {
  return typeof error?.message === 'string' && error.message.trim() ? error.message : fallback;
}

export default function Auth({ accountRole = null, initialMode = 'login' }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams?.get('next') || '');
  const signup = initialMode === 'signup';
  const [role, setRole] = useState(accountRole || 'fan');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [stageName, setStageName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [country, setCountry] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [trainingOk, setTrainingOk] = useState(true);
  const [underage, setUnderage] = useState(false);
  // Country names come from the device's own language data, and the
  // server's list is not word for word the browser's ("Falkland Islands"
  // against "Falkland Islands (Islas Malvinas)"). So the list is filled
  // in once the page is in the browser, and the two never disagree.
  const [countries, setCountries] = useState([]);
  useEffect(() => { setCountries(countryOptions()); }, []);
  const trigger = searchParams?.get('trigger') || 'direct';

  const target = () => afterSignIn(next);
  const withNext = path => next ? `${path}?next=${encodeURIComponent(next)}` : path;

  useEffect(() => { if (signup) track('signup.started', { trigger }); }, [signup, trigger]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getSession();
        if (cancelled || !session?.user) return;
        const result = await ensureProfile(session.user);
        if (cancelled) return;
        if (result.error || !['artist', 'viewer'].includes(result.profile?.role)) {
          setError('We couldn’t load your account profile. Please contact build@loudentify.app.');
          return;
        }
        router.replace(target());
      } catch {
        if (!cancelled) setError('We couldn’t connect to your account. Please try again.');
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => { cancelled = true; };
    // Each route mounts its own form. Preserve the requested destination on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (submitting || checking) return;
    setError('');
    const dbRole = role === 'artist' ? 'artist' : 'viewer';
    if (signup) {
      const form = {
        ...splitFullName(fullName), username, dateOfBirth, country, city: '', email: email.trim(), password,
        stageName: role === 'artist' ? stageName.trim() : '', acceptTerms, trainingDataOptOut: role === 'artist' ? !trainingOk : false,
      };
      // The same rules the server applies, so most mistakes are caught
      // before anything is sent. A date under 18 is not sent at all.
      const v = validateSignup({ ...form, role: dbRole });
      if (v.underage) { setUnderage(true); track('signup.underage', { trigger }); return; }
      if (role === 'artist' && !form.stageName) return setError('Please enter your stage name.');
      if (!v.ok) return setError(firstSignupError(v.errors));
      setSubmitting(true);
      try {
        const res = await api('/api/viewer/signup', { method: 'POST', body: { ...form, role: dbRole, trigger, termsVersion: TERMS_VERSION } });
        if (res.data?.underage) { setUnderage(true); return; }
        if (!res.ok) return setError(firstSignupError(res.data?.errors) || res.data?.error || 'Could not create your account. Please try again.');
        const { error: signInError } = await getSupabase().auth.signInWithPassword({ email: v.values.email, password: v.values.password });
        if (signInError) return setError('Your account was created, but signing in failed. Please sign in.');
        await refreshProfile();
        track('signup.completed', { trigger, role: dbRole });
        router.push(afterSignUp(dbRole, next));
      } catch (error) {
        setError(message(error, 'We couldn’t connect. Please check your connection and try again.'));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setSubmitting(true);
    try {
      const { error: signInError } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
      // One answer for a wrong address and a wrong password: which of the
      // two it was is not something to tell a stranger.
      if (signInError) return setError('That email and password don’t match.');
      await refreshProfile();
      router.push(target());
    } catch (error) {
      setError(message(error, 'We couldn’t connect. Please check your connection and try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  // Under 18: nothing was sent and nothing was kept (lib/signupRules.js).
  if (underage) return <div className={styles.confirmation} data-testid="under-age"><h3>You need to be {MIN_AGE} to use Loudentify.</h3><p role="status">Thanks for your interest. Shows here are live and unedited, and fans can send money to artists, so we keep it to adults. We have not kept the date you entered. Come back when you turn {MIN_AGE} and the music will still be here.</p><button type="button" className={styles.submit} onClick={() => { setUnderage(false); setDateOfBirth(''); }}>I entered the wrong date →</button></div>;

  return (
    <form className={styles.auth} onSubmit={submit}>
      <fieldset disabled={submitting || checking} className={styles.fieldset}>
        {signup ? <>
          <div className={styles.roles} aria-label="Choose account type">
            <button type="button" onClick={() => setRole('fan')} aria-pressed={role === 'fan'} className={`${styles.roleButton} ${role === 'fan' ? styles.roleActive : ''}`}><span aria-hidden="true">♡</span><strong>I’m a fan</strong><small>Find your front row</small></button>
            <button type="button" onClick={() => setRole('artist')} aria-pressed={role === 'artist'} className={`${styles.roleButton} ${role === 'artist' ? styles.roleActive : ''}`}><span aria-hidden="true">♫</span><strong>I’m an artist</strong><small>Make the stage yours</small></button>
          </div>
          <div className={styles.signupFields}>
            <div className={styles.field}><label className={styles.label} htmlFor="auth-full-name">FULL NAME</label><input id="auth-full-name" className={styles.input} value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your full name" autoComplete="name" maxLength={120} required /></div>
            {role === 'artist' && <div className={styles.field}><label className={styles.label} htmlFor="auth-stage-name">STAGE NAME</label><input id="auth-stage-name" className={styles.input} value={stageName} onChange={e => setStageName(e.target.value)} placeholder="e.g. DJ Nova" autoComplete="nickname" maxLength={80} aria-describedby="stage-name-help" required /><p id="stage-name-help" className={styles.helper}>Your public name. Spaces and capitals are welcome.</p></div>}
            <div className={styles.field}><label className={styles.label} htmlFor="auth-username">{role === 'artist' ? 'UNIQUE HANDLE' : 'USERNAME'}</label><input id="auth-username" className={styles.input} value={username} onChange={e => { e.target.setCustomValidity(''); setUsername(normaliseUsername(e.target.value.replace(/^@/, ''))); }} onInvalid={e => e.target.setCustomValidity(validateUsername(e.target.value) || '')} placeholder={role === 'artist' ? 'e.g. dj_nova' : 'your_name'} autoComplete="username" autoCapitalize="none" autoCorrect="off" minLength={3} maxLength={20} pattern="[a-z0-9_]{3,20}" aria-describedby="username-help" required /><p id="username-help" className={styles.helper}>3–20 letters, numbers or underscores. No spaces. Capitals become lowercase.</p></div>
            <div className={styles.field}><label className={styles.label} htmlFor="auth-dob">DATE OF BIRTH</label><input id="auth-dob" className={styles.input} type="date" value={dateOfBirth} onChange={e => setDateOfBirth(e.target.value)} autoComplete="bday" aria-describedby="age-help" required /><p id="age-help" className={styles.helper}>You must be 18 or over.</p></div>
            <div className={styles.field}><label className={styles.label} htmlFor="auth-country">COUNTRY</label><select id="auth-country" className={styles.select} value={country} onChange={e => setCountry(e.target.value)} autoComplete="country" required><option value="">Select country</option>{countries.map(option => <option key={option.code} value={option.code}>{option.name}</option>)}</select></div>
          </div>
        </> : <div className={styles.loginContext}><span aria-hidden="true">●</span>{accountRole === 'artist' ? 'ARTIST' : accountRole === 'fan' ? 'FAN' : 'ACCOUNT'} SIGN IN</div>}
        <div className={styles.credentials}>
          <div className={styles.field}><label className={styles.label} htmlFor="auth-email">EMAIL ADDRESS</label><input id="auth-email" className={styles.input} type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={254} required /></div>
          <div className={styles.field}><label className={styles.label} htmlFor="auth-password">PASSWORD</label><div className={styles.passwordWrap}><input id="auth-password" className={styles.input} type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder={signup ? 'Create a strong password' : 'Your password'} autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : undefined} aria-describedby={signup ? 'password-help' : undefined} required /><button type="button" className={styles.showPassword} onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>{showPassword ? 'HIDE' : 'SHOW'}</button></div>{signup && <p id="password-help" className={styles.helper}>At least 8 characters. Choose a password unique to this account.</p>}</div>
        </div>
        {!signup && <Link href="/forgot-password" className={styles.forgotLink}>Forgot password?</Link>}
        {signup && <label className={styles.privacy} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
          <input type="checkbox" checked={acceptTerms} onChange={e => setAcceptTerms(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0, accentColor: '#2ec4b6' }} data-testid="accept-terms" />
          <span>I am {MIN_AGE} or over and agree to the <Link href="/legal/terms">Terms and Conditions</Link> and <Link href="/legal/community-guidelines">Community Guidelines</Link>.</span>
        </label>}
        {signup && role === 'artist' && <label className={styles.privacy} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
          <input type="checkbox" checked={trainingOk} onChange={e => setTrainingOk(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0, accentColor: '#2ec4b6' }} data-testid="training-ok" />
          <span><strong>Help the AI director learn from my shows.</strong> On by default, only your own performance, only inside Loudentify. Switch it off here or any time in Settings.</span>
        </label>}
        {signup && <p className={styles.privacy}>Read how we handle your details in our <Link href="/privacy">Privacy Notice</Link>. Creating an account does not subscribe you to the waitlist.</p>}
        {error && <div className={styles.error} role="alert">{error}</div>}
        <button type="submit" className={styles.submit} disabled={submitting || checking}>{checking ? 'CHECKING YOUR SESSION…' : submitting ? signup ? 'CREATING YOUR ACCOUNT…' : 'SIGNING YOU IN…' : signup ? 'Create your account →' : 'Step inside →'}</button>
      </fieldset>
      <p className={styles.switchMode}>{signup ? 'Already part of the show?' : 'New to Loudentify?'} <Link href={signup ? withNext(accountRole ? `/auth/${accountRole}` : '/auth') : withNext(accountRole ? `/signup/${accountRole}` : '/signup')}>{signup ? 'Sign in' : 'Create an account'} ↗</Link></p>
    </form>
  );
}
