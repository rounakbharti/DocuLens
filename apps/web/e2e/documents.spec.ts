import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { makePdf } from '../../api/test/fixtures/files';

const pdf = (name: string, text: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: makePdf([text]),
});

async function signUp(page: Page) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(`${randomUUID()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/app');
}

test('upload a document, add a version and delete it', async ({ page }) => {
  await signUp(page);
  await expect(page.getByText('Nothing here yet')).toBeVisible();

  const picker = page.getByLabel(/Choose files/);
  await picker.setInputFiles(pdf('Lease.pdf', 'first'));
  const row = page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').first();
  await expect(row).toContainText('Lease');
  await expect(row).toContainText('Version 1 · 1 page');
  await expect(row).toContainText('Ready');

  await page.getByRole('button', { name: 'Lease', exact: true }).click();
  const details = page.getByRole('dialog', { name: 'Lease' });
  await expect(details).toContainText('Used for answersVersion 1');
  await expect(details).toContainText('Passages1');
  await expect(details.getByRole('heading', { name: 'Summary' })).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();

  await picker.setInputFiles(pdf('Lease.pdf', 'first'));
  await page.getByRole('dialog', { name: 'You already have this file' }).press('Escape');

  await picker.setInputFiles(pdf('Lease.pdf', 'second'));
  await page.getByRole('button', { name: 'Add as new version' }).click();
  await expect(row).toContainText('Version 2');
  await expect(row).toContainText('Ready');

  const menu = page.getByRole('button', { name: 'Actions for Lease' });
  await menu.click();
  const file = await page.getByRole('link', { name: 'Open original' }).getAttribute('href');
  const response = await page.request.get(file ?? '');
  expect(response.headers()['content-type']).toBe('application/pdf');
  expect(await response.body()).toEqual(pdf('', 'second').buffer);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Lease was deleted.')).toBeVisible();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
});

test('a document that cannot be processed says why and can be retried', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles(pdf('Scan.pdf', ''));
  const row = page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').first();
  await expect(row).toContainText('Failed');
  await expect(row).toContainText('It may be a scan');

  await page.getByRole('button', { name: 'Actions for Scan' }).click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Scan will be read again.')).toBeVisible();
  await expect(row).toContainText('Failed');
});

test('files that cannot be read are refused with a reason', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles([
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') },
    { name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') },
    { name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(18 * 1024 * 1024, 'a') },
  ]);

  await expect(page.getByText('Upload a PDF, DOCX, TXT or MD file.')).toBeVisible();
  await expect(page.getByText('This file is named .pdf but isn’t a PDF.')).toBeVisible();
  // Close to the size limit, to prove that such files get through the web server to the API.
  await expect(page.getByText('large.txt was uploaded.')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Dismiss photo.png' }).click();
  await expect(page.getByText('photo.png')).toBeHidden();
});
