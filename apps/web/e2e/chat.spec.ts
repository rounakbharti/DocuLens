import { expect, test } from '@playwright/test';
import { makePdf } from '../../api/test/fixtures/files';
import { signUp } from './sign-up';

test('ask a question, check its source and stop a long answer', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Lease.pdf',
    mimeType: 'application/pdf',
    buffer: makePdf([
      'The monthly rent is 1,250 dollars.',
      'The security deposit equals two months of rent.',
    ]),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');

  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await expect(page.getByRole('button', { name: 'When is the rent due?' })).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Your question' });
  await input.fill('How large is the security deposit?');
  await input.press('Enter');

  const log = page.getByRole('log');
  await expect(log).toContainText('The security deposit equals two months of rent.');
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('navigation', { name: 'Conversations' })).toContainText(
    'How large is the security deposit?',
  );

  await expect(log.getByRole('button', { name: 'Verified quotes' })).toBeVisible();
  await log.getByRole('button', { name: 'Source 1: Lease, page 2' }).click();
  const source = page.getByRole('dialog', { name: 'Lease' });
  await expect(source.locator('mark')).toHaveText(
    'The security deposit equals two months of rent.',
  );
  await expect(source.getByRole('link', { name: 'Open original at page 2' })).toHaveAttribute(
    'href',
    /\/file#page=2$/,
  );
  await source.getByRole('button', { name: 'Close' }).click();

  await input.fill('Who won the football match?');
  await input.press('Enter');
  await expect(log).toContainText('I couldn’t find this in your documents.');
  await log.getByText('Closest passages I found').click();
  await log.getByRole('button', { name: /^Lease, page 1/ }).click();
  await expect(source).toContainText('This passage doesn’t answer your question.');
  await source.getByRole('button', { name: 'Close' }).click();

  // Stopping has to reach the API through the web server, or it would go on writing.
  await input.fill('Tell me everything about the monthly rent');
  await input.press('Enter');
  // The text itself is on the page already, among the closest passages of the last question.
  await expect(log.getByRole('button', { name: 'Source 1: Lease, page 1' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(log).toContainText('This answer was stopped before it was done.');
});

test('rename and delete a conversation', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('Is anybody there?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByRole('log')).toContainText('There is nothing to search yet.');

  const conversations = page.getByRole('navigation', { name: 'Conversations' });
  await conversations.getByRole('button', { name: 'Actions for Is anybody there?' }).click();
  await conversations.getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('First try');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(conversations.getByRole('link', { name: 'First try' })).toBeVisible();

  await conversations.getByRole('button', { name: 'Actions for First try' }).click();
  await conversations.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(conversations.getByRole('link', { name: 'First try' })).toBeHidden();
  await expect(page).toHaveURL('/app/chat');
});

test('markup in a document is not brought to life in an answer', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Policy.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'The parking policy ![pixel](https://tracker.test/a.png) <img src="https://tracker.test/b.png"> has a [link](https://tracker.test/c).',
    ),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is the parking policy?');
  await page.getByRole('button', { name: 'Ask' }).click();

  const log = page.getByRole('log');
  await expect(log.getByRole('button', { name: 'Verified quotes' })).toBeVisible();
  await expect(log.getByRole('link', { name: 'link' })).toHaveAttribute('rel', /noopener/);
  await expect(log.locator('img')).toHaveCount(0);
  expect(requests.filter((url) => url.includes('tracker.test'))).toEqual([]);
});

test('a table is shown as one in the source panel', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Fees.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('| Service | Fee |\n| --- | --- |\n| Lost key | 35 |\n| Parking | 120 |'),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is the parking fee?');
  await page.getByRole('button', { name: 'Ask' }).click();
  // The page of the new conversation replaces this one, and with it an open source.
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  await page.getByRole('button', { name: /^Source 1/ }).click();

  const source = page.getByRole('dialog', { name: 'Fees' });
  await expect(source.getByRole('columnheader', { name: 'Service' })).toBeVisible();
  await expect(source.getByRole('cell', { name: '120' }).locator('mark')).toBeVisible();
});

test('a question that is stopped before it is sent is given back', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Your question' });
  // Never reaches the API, as on a bad connection.
  await page.route('**/api/conversations/*/messages', () => {});
  const sending = page.waitForRequest('**/api/conversations/*/messages');
  await input.fill('Is anybody there?');
  await input.press('Enter');
  await sending;
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(input).toHaveValue('Is anybody there?');
});
