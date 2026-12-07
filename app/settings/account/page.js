// app/settings/account/page.js — Settings, Account: the name, photo and
// music, the account type, the YouTube connection, and the data controls
// (export, signed-in devices, closing the account). The pilot's form, as
// it is on loudentify.app, moved here from /settings on 7 Dec 2026 when
// /settings became the hub.
import AccountSettings from '../../../components/AccountSettings';
import PageShell from '../../../components/PageShell';

export const metadata = { title: 'Account · Loudentify', description: 'Account and security settings' };

export default function AccountSettingsPage({ searchParams }) {
  const yt = searchParams?.youtube;
  return (
    <PageShell active="settings">
      <AccountSettings youtubeResult={yt === 'connected' || yt === 'error' ? yt : null} />
    </PageShell>
  );
}
