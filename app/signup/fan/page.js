// /signup/fan — create a fan account (app/signup/page.js says why this is open on staging).
import AccountSignInPage from '../../../components/AccountSignInPage';

export const metadata = { title: 'Fan sign up | Loudentify', description: 'Create your Loudentify fan account.' };
export default function FanSignupPage() { return <AccountSignInPage accountRole="fan" mode="signup" />; }
