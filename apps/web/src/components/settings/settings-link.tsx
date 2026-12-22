'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { iconButton } from '@/components/button';
import { Icon } from '@/components/icons';

export function SettingsLink({ email }: { email: string }) {
  return (
    <Link
      href="/app/settings"
      aria-label="Settings"
      title={`Settings for ${email}`}
      aria-current={usePathname() === '/app/settings' ? 'page' : undefined}
      className={iconButton}
    >
      <Icon name="user" className="size-5" />
    </Link>
  );
}
