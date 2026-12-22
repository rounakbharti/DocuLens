import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoMark } from '@/components/logo';
import { LogoutButton } from '@/components/logout-button';
import { MainNav } from '@/components/main-nav';
import { QuickSearch } from '@/components/quick-search';
import { SettingsLink } from '@/components/settings/settings-link';
import { ThemeToggle } from '@/components/theme-toggle';
import { ToastProvider } from '@/components/toasts';
import { getCurrentUser } from '@/lib/server-api';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();

  return (
    <div className="flex h-dvh flex-col">
      <a
        href="#content"
        className="sr-only rounded-lg bg-surface px-4 py-2 text-sm font-medium focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-30"
      >
        Skip to content
      </a>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:gap-4 sm:px-4">
        <Link
          href="/app"
          aria-label="DocuLens"
          className="flex items-center gap-2 rounded-lg font-semibold tracking-tight"
        >
          <LogoMark />
          <span className="hidden text-lg sm:block">DocuLens</span>
        </Link>
        <MainNav />
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
          <QuickSearch />
          <ThemeToggle />
          <span className="hidden max-w-56 min-w-0 truncate pl-2 text-sm text-muted xl:block">
            {user.email}
          </span>
          <SettingsLink email={user.email} />
          {/* On a phone there is only room for it on the settings page. */}
          <div className="hidden items-center gap-3 sm:flex">
            <LogoutButton />
          </div>
        </div>
      </header>
      <ToastProvider>{children}</ToastProvider>
    </div>
  );
}
