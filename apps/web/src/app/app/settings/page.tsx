import type { Metadata } from 'next';
import { LogoutButton } from '@/components/logout-button';
import { DeleteAccount } from '@/components/settings/delete-account';
import { UsageToday } from '@/components/settings/usage-today';
import { getCurrentUser, getUsage } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const [{ email }, usage] = await Promise.all([getCurrentUser(), getUsage()]);

  return (
    <main id="content" className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <h1 className="mb-6 font-serif text-4xl font-medium tracking-tight">Settings</h1>
        <div className="space-y-6">
          <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
            <h2 className="font-semibold">Account</h2>
            <p className="mt-1 text-sm break-words text-muted">You are logged in as {email}.</p>
            <div className="mt-4 flex items-center gap-3 sm:hidden">
              <LogoutButton />
            </div>
          </section>
          <UsageToday usage={usage} />
          <section className="rounded-2xl border border-danger-line bg-surface p-6 shadow-card">
            <h2 className="font-semibold">Delete account</h2>
            <p className="mt-1 mb-4 text-sm leading-6 text-muted">
              Deletes your account with all documents, their versions, and all conversations.
            </p>
            <DeleteAccount email={email} />
          </section>
        </div>
      </div>
    </main>
  );
}
