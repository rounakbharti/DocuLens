'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from './icons';

const pages = [
  { href: '/app', label: 'Documents', icon: 'file' },
  { href: '/app/chat', label: 'Chat', icon: 'chat' },
] as const;

export function MainNav() {
  const pathname = usePathname();
  const isCurrent = (href: string) =>
    href === '/app' ? pathname === href : pathname.startsWith(href);

  return (
    <nav aria-label="Main" className="flex gap-1">
      {pages.map(({ href, label, icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={isCurrent(href) ? 'page' : undefined}
          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-hover hover:text-ink aria-[current]:bg-brand-soft aria-[current]:text-brand-ink"
        >
          <Icon name={icon} className="hidden size-4 sm:block" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
