import type { Page } from '@playwright/test';

export type Theme = 'light' | 'dark';

/** Opens every page as for a visitor who chose light before. Dark needs no choice. */
export async function chooseTheme(page: Page, theme: Theme) {
  if (theme === 'light') await page.addInitScript(() => localStorage.setItem('theme', 'light'));
}
