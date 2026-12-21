import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const password = 'correct horse battery';

test('sign up, log out and log back in', async ({ page }) => {
  const email = `${randomUUID()}@example.com`;

  await page.goto('/');
  await page.getByRole('link', { name: 'Get started' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL('/app');
  await expect(page.getByText(email)).toBeVisible();

  await page.goto('/login');
  await expect(page).toHaveURL('/app');

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/app');
  await expect(page).toHaveURL('/login');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('not the password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Invalid email or password')).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/app');
  await expect(page.getByText(email)).toBeVisible();
});

test('the sign-up form points out invalid fields', async ({ page }) => {
  await page.goto('/signup');
  const email = page.getByLabel('Email');
  const passwordField = page.getByLabel('Password', { exact: true });

  await email.fill('nope');
  await passwordField.fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription('Enter a valid email address');
  await expect(passwordField).toHaveAccessibleDescription('Use at least 10 characters');

  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(passwordField).toHaveAttribute('type', 'text');
  await expect(page).toHaveURL('/signup');
});
