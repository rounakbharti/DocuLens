import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { makePdf } from '../../api/test/fixtures/files';

const password = 'correct horse battery';
const lease = (rent: string) => ({
  name: 'Lease.pdf',
  mimeType: 'application/pdf',
  buffer: makePdf(['This lease is for one year.', `The monthly rent is ${rent} dollars.`]),
});

test('from signing up to deleting the account', async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto('/');
  await expect(page).toHaveTitle('DocuLens — See beyond your documents.');
  await page.getByRole('link', { name: 'Get started' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  // Upload
  const files = page.getByLabel(/Choose files/);
  await expect(files).toBeEnabled();
  await files.setInputFiles(lease('900'));
  const row = page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').first();
  await expect(row).toContainText('Ready');
  await expect(page.getByText('Lease is ready for questions.')).toBeVisible();

  // Ask, and check the source
  const chat = page.getByRole('link', { name: 'Chat', exact: true });
  const input = page.getByRole('textbox', { name: 'Your question' });
  const log = page.getByRole('log');
  await chat.click();
  await input.fill('What is the monthly rent?');
  await input.press('Enter');
  await expect(log).toContainText('900 dollars');
  await log.getByRole('button', { name: 'Source 1: Lease, page 2' }).click();
  const source = page.getByRole('dialog', { name: 'Lease' });
  await expect(source.locator('mark')).toHaveText('The monthly rent is 900 dollars.');
  await source.getByRole('button', { name: 'Close' }).click();

  // A new version changes the answer
  const documents = page.getByRole('link', { name: 'Documents', exact: true });
  await documents.click();
  await files.setInputFiles(lease('950'));
  await page.getByRole('button', { name: 'Add as new version' }).click();
  await expect(row).toContainText('Version 2');
  await expect(row).toContainText('Ready');
  await chat.click();
  await input.fill('What is the monthly rent?');
  await input.press('Enter');
  await expect(log).toContainText('950 dollars');
  await expect(log).not.toContainText('900 dollars');

  // Without the document, there is nothing left to answer from
  await documents.click();
  await page.getByRole('button', { name: 'Actions for Lease' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  await chat.click();
  await input.fill('What is the monthly rent?');
  await input.press('Enter');
  await expect(log).toContainText('There is nothing to search yet.');

  // Delete the account
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'AI usage today' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await dialog.getByLabel('Your email').fill(email);
  await dialog.getByLabel('Your password').fill(password);
  await dialog.getByRole('button', { name: 'Delete account permanently' }).click();
  await expect(page).toHaveURL('/');
  await page.goto('/app');
  await expect(page).toHaveURL('/login');
});
