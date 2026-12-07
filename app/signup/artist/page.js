// /signup/artist — create an artist account (app/signup/page.js says why this is open on staging).
import AccountSignInPage from '../../../components/AccountSignInPage';

export const metadata = { title: 'Artist sign up | Loudentify', description: 'Create your Loudentify artist account.' };
export default function ArtistSignupPage() { return <AccountSignInPage accountRole="artist" mode="signup" />; }
