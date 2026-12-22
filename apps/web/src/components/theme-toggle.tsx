'use client';

import { toggleTheme } from '@/lib/theme';
import { iconButton } from './button';
import { Icon } from './icons';

export function ThemeToggle() {
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Switch between light and dark"
      title="Switch between light and dark"
      className={iconButton}
    >
      <Icon name="sun" className="size-4.5 theme-dark:hidden" />
      <Icon name="moon" className="hidden size-4.5 theme-dark:block" />
    </button>
  );
}
