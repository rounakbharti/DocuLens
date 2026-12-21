import { expect, test, type Page } from '@playwright/test';
import { signUp } from './sign-up';

async function upload(page: Page, text: string) {
  await page
    .getByLabel(/Choose files/)
    .setInputFiles({ name: 'Lease.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
}

async function askAboutRent(page: Page) {
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is the monthly rent?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  return page.getByRole('log');
}

test('a new version changes the answer, and deleting removes the sources', async ({ page }) => {
  await signUp(page);
  await upload(page, 'The monthly rent is 900 dollars.');
  const row = page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').first();
  await expect(row).toContainText('Ready');
  const log = await askAboutRent(page);
  await expect(log).toContainText('900 dollars');
  await expect(log.getByRole('button', { name: 'Source 1: Lease', exact: true })).toBeVisible();

  const documents = page.getByRole('link', { name: 'Documents', exact: true });
  await documents.click();
  await upload(page, 'The monthly rent is 950 dollars.');
  await page.getByRole('button', { name: 'Add as new version' }).click();
  await expect(row).toContainText('Version 2');
  await expect(row).toContainText('Ready');
  await askAboutRent(page);
  await expect(log).toContainText('950 dollars');
  await expect(log).not.toContainText('900 dollars');
  await log.getByRole('button', { name: 'Source 1: Lease v2' }).click();
  await expect(page.getByRole('dialog', { name: 'Lease' })).toContainText('Version 2');
  await page.getByRole('button', { name: 'Close' }).click();

  // The newest conversation comes first. Both are named after the same question.
  const conversations = page
    .getByRole('navigation', { name: 'Conversations' })
    .getByRole('link', { name: 'What is the monthly rent?' });

  await documents.click();
  await row.getByRole('button', { name: 'Lease', exact: true }).click();
  const versions = page.getByRole('list', { name: 'Versions' }).getByRole('listitem');
  await expect(versions).toHaveText([/Version 2.*Used for answers/, /Version 1.*Replaced/]);
  await page.getByRole('button', { name: 'Delete old versions' }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(versions).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Delete old versions' })).toBeHidden();

  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await conversations.last().click();
  await log.getByRole('button', { name: 'Source 1: deleted' }).click();
  await expect(page.getByRole('dialog', { name: 'Lease' })).toContainText(
    'The version that this quote came from was deleted',
  );
  await page.getByRole('button', { name: 'Close' }).click();
  await conversations.first().click();
  await expect(log.getByRole('button', { name: 'Source 1: Lease v2' })).toBeVisible();

  await documents.click();
  await page.getByRole('button', { name: 'Actions for Lease' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Also delete conversations/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Lease was deleted.')).toBeVisible();

  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await conversations.first().click();
  const source = log.getByRole('button', { name: 'Source 1: deleted' });
  await expect(source).toHaveText('Source deleted');
  await source.click();
  await expect(page.getByRole('dialog', { name: 'Source deleted' })).toBeVisible();
});

test('deleting a document can take its conversations along', async ({ page }) => {
  await signUp(page);
  await upload(page, 'The monthly rent is 900 dollars.');
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await expect(await askAboutRent(page)).toContainText('900 dollars');

  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await page.getByRole('button', { name: 'Actions for Lease' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('checkbox', { name: /Also delete conversations/ }).check();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Lease was deleted.')).toBeVisible();

  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await expect(page.getByText('Ask about your documents')).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Conversations' }).getByRole('listitem'),
  ).toHaveCount(0);
});

test('delete an account', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  const email = /logged in as (\S+)\.$/.exec(
    await page.getByText('You are logged in as').innerText(),
  )?.[1];
  await page.getByRole('button', { name: 'Delete account' }).click();

  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  const confirm = dialog.getByRole('button', { name: 'Delete account permanently' });
  await dialog.getByLabel('Your email').fill(email ?? '');
  await dialog.getByLabel('Your password').fill('not the password');
  await confirm.click();
  await expect(dialog.getByLabel('Your password')).toHaveAccessibleDescription(
    'This isn’t your password',
  );

  await dialog.getByLabel('Your password').fill('correct horse battery');
  await confirm.click();
  await expect(page).toHaveURL('/');
  await page.goto('/app');
  await expect(page).toHaveURL('/login');

  await page.getByLabel('Email').fill(email ?? '');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Invalid email or password')).toBeVisible();
});
