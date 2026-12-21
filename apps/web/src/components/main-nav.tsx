'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const pages = [
  { href: '/app', label: 'Documents' },
  { href: '/app/chat', label: 'Chat' },
];

export function MainNav() {
  const pathname = usePathname();
  const isCurrent = (href: string) =>
    href === '/app' ? pathname === href : pathname.startsWith(href);

  return (
    <nav aria-label="Main" className="flex gap-1">
      {pages.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={isCurrent(href) ? 'page' : undefined}
          className="rounded-lg px-2.5 py-1.5 text-sm text-stone-600 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-stone-900 aria-[current]:bg-stone-100 aria-[current]:font-medium aria-[current]:text-stone-900"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
