'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function SettingsLink() {
  return (
    <Link
      href="/app/settings"
      aria-label="Settings"
      title="Settings"
      aria-current={usePathname() === '/app/settings' ? 'page' : undefined}
      className="flex size-9 items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-stone-900 aria-[current]:bg-stone-100 aria-[current]:text-stone-900"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-none stroke-current">
        <circle cx="12" cy="8" r="4" strokeWidth="1.75" />
        <path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    </Link>
  );
}
