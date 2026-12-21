import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

/** Creates an account and ends up on the documents page. */
export async function signUp(page: Page) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(`${randomUUID()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/app');
  // From here on the page reacts to what the test does.
  await expect(page.getByLabel(/Choose files/)).toBeEnabled();
}
