import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoutButton } from '@/components/logout-button';
import { MainNav } from '@/components/main-nav';
import { SettingsLink } from '@/components/settings/settings-link';
import { ToastProvider } from '@/components/toasts';
import { getCurrentUser } from '@/lib/server-api';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();

  return (
    <div className="flex h-dvh flex-col">
      <a
        href="#content"
        className="sr-only rounded-lg bg-white px-4 py-2 text-sm font-medium focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-30"
      >
        Skip to content
      </a>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:gap-4 sm:px-6">
          <Link href="/app" className="text-lg font-semibold tracking-tight">
            DocuLens
          </Link>
          <MainNav />
          <span className="ml-auto hidden min-w-0 truncate text-sm text-stone-600 md:block">
            {user.email}
          </span>
          <div className="ml-auto flex items-center gap-3 md:ml-0">
            <SettingsLink />
            {/* On a phone there is only room for it on the settings page. */}
            <div className="hidden items-center gap-3 sm:flex">
              <LogoutButton />
            </div>
          </div>
        </div>
      </header>
      <ToastProvider>{children}</ToastProvider>
    </div>
  );
}
