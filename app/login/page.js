// /login — the address staging used for signing in, and the one the app,
// emails and older links still point at. It is the same page as /auth
// now: the live site's sign-in (components/AccountSignInPage.jsx).
import AccountSignInPage from '../../components/AccountSignInPage';

export const metadata = { title: 'Sign In | Loudentify', description: 'Sign in to your existing artist or fan account.' };
export default function LoginPage() { return <AccountSignInPage />; }
