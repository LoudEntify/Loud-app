// /signup — create an account, in the live site's look.
//
// On the live site this address sends people to the waitlist: sign-up is
// hidden until launch. On staging it is open, because nothing can be
// tested without an account (docs/DECISIONS.md, 7 Dec). The page is the
// live site's own sign-up layout (AccountSignInPage in "signup" mode,
// which `main` has and does not link to).
import AccountSignInPage from '../../components/AccountSignInPage';

export const metadata = { title: 'Create your account | Loudentify', description: 'One account for live music on Loudentify, as a fan or as an artist.' };
export default function SignupPage() { return <AccountSignInPage mode="signup" />; }
