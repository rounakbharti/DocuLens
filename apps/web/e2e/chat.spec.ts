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
  const chip = log.getByRole('button', { name: 'Source 1: Lease, page 2' });
  await chip.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: 'Page 2' })).toContainText(
    'The security deposit equals two months of rent.',
  );
  await chip.click();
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
  await expect(source).toContainText('I couldn’t confirm an answer from this passage.');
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
  await page.getByRole('button', { name: /^Source 1/ }).click();

  const source = page.getByRole('dialog', { name: 'Fees' });
  await expect(source.getByRole('columnheader', { name: 'Service' })).toBeVisible();
  await expect(source.getByRole('cell', { name: '120' }).locator('mark')).toBeVisible();
});

test('tables among the closest passages are shown as tables', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Fees.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('| Service | Fee |\n| --- | --- |\n| Lost key | 35 |\n| Parking | 120 |'),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('Who won the match?');
  await page.getByRole('button', { name: 'Ask' }).click();

  // The page of the new conversation replaces this one, and what was opened on it.
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  const log = page.getByRole('log');
  await log.getByText('Closest passages I found').click();
  await expect(log).toContainText('I couldn’t confirm an answer from these.');
  await expect(log.getByRole('cell', { name: 'Lost key' })).toBeVisible();
  await expect(log).not.toContainText('| --- |');
  // The whole card opens the passage, not only its title.
  await log.getByRole('listitem').filter({ hasText: 'Lost key' }).click();
  await expect(page.getByRole('dialog', { name: 'Fees' })).toBeVisible();
});

test('says that the AI service is busy while it tries again', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Parking.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('The busy car park closes at 23:00.'),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Your question' })
    .fill('When does it close, the busy car park?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByText('The AI service is busy, trying again…')).toBeVisible();
  await expect(page.getByRole('log')).toContainText('The busy car park closes at 23:00.');
  await expect(page.getByText('The AI service is busy, trying again…')).toBeHidden();
});

test('choose which documents are searched', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles(
    ['North', 'South', 'East', 'West', 'Centre', 'Harbour'].map((name) => ({
      name: `${name}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from(`The parking permit costs money in the ${name} district.`),
    })),
  );
  await expect(
    page.getByRole('list', { name: 'Your documents' }).getByText('Ready', { exact: true }),
  ).toHaveCount(6);
  await page.getByRole('link', { name: 'Chat', exact: true }).click();

  const picker = page.getByRole('button', { name: /^Searching:/ });
  await expect(picker).toHaveText('Searching: All 6 documents');
  await picker.hover();
  await expect(page.getByText('Choose which documents to search')).toBeVisible();
  await picker.click();
  await page.getByRole('searchbox', { name: 'Find a document' }).fill('sou');
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await page.getByRole('checkbox', { name: 'South' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(picker).toBeFocused();
  await expect(picker).toHaveText('Searching: 1 of 6 documents');

  const input = page.getByRole('textbox', { name: 'Your question' });
  const asked = page.waitForRequest('**/api/conversations/*/messages');
  await input.fill('Where does the parking permit cost money?');
  await input.press('Enter');
  expect(((await asked).postDataJSON() as { documentIds: string[] }).documentIds).toHaveLength(1);
  await expect(
    page.getByRole('log').getByRole('button', { name: /^Source 1: South/ }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Remove South' }).click();
  await expect(picker).toHaveText('Searching: All 6 documents');
  await expect(input).toBeFocused();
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

test('a source and a typed question outlast the first answer', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Lease.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('The monthly rent is 900 dollars.'),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await page.getByRole('link', { name: 'Chat', exact: true }).click();

  // Holds back the page of the saved conversation until the source is open.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/app\/chat\/[0-9a-f-]{36}/, async (route) => {
    await held;
    await route.continue();
  });
  const input = page.getByRole('textbox', { name: 'Your question' });
  await input.fill('What is the monthly rent?');
  await input.press('Enter');
  const citation = page.getByRole('button', { name: /^Source 1/ });
  await expect(citation).toBeVisible();
  await input.fill('And the deposit?');
  await citation.click();
  const source = page.getByRole('dialog', { name: 'Lease' });
  await expect(source.locator('mark')).toBeVisible();
  await expect(page).toHaveURL('/app/chat');
  release();
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  await expect(source.locator('mark')).toBeVisible();
  await source.getByRole('button', { name: 'Close' }).click();
  await expect(input).toHaveValue('And the deposit?');
});

test('says when answers resume once the daily quota is used up', async ({ page }) => {
  await signUp(page);
  await page.getByLabel(/Choose files/).setInputFiles({
    name: 'Parking.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('The parking quota is 3 cars.'),
  });
  await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What is the parking quota?');
  await page.getByRole('button', { name: 'Ask' }).click();

  const log = page.getByRole('log');
  await expect(log).toContainText('The free AI quota for the day ran out.');
  await expect(log).toContainText(/Answers resume on .*\d/);
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  const answered = page.waitForResponse('**/api/conversations/*/messages');
  await log.getByRole('button', { name: 'Try again' }).click();
  await (await answered).finished();
  await expect(log.getByRole('button', { name: 'Try again' })).toBeVisible();
  // The new attempt takes the place of the first one.
  await expect(log.getByText('What is the parking quota?')).toHaveCount(1);
  await page.reload();
  await expect(log.getByText('What is the parking quota?')).toHaveCount(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 700 } });

  test('conversations are in a drawer', async ({ page }) => {
    await signUp(page);
    await page.getByRole('link', { name: 'Chat', exact: true }).click();
    await page.getByRole('textbox', { name: 'Your question' }).fill('Is anybody there?');
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
    await page.getByRole('link', { name: 'New conversation' }).click();
    await expect(page).toHaveURL('/app/chat');

    await page.getByRole('button', { name: 'Conversations' }).click();
    const drawer = page.getByRole('dialog', { name: 'Conversations' });
    await drawer.getByRole('link', { name: 'Is anybody there?' }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('log')).toContainText('There is nothing to search yet.');
    for (const path of ['/app', '/app/chat', '/app/settings']) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBe(0);
    }
  });
});

test('a question that is sent while a new conversation gets its page is not lost', async ({
  page,
}) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/app\/chat\/[0-9a-f-]{36}/, async (route) => {
    await held;
    await route.continue();
  });
  const input = page.getByRole('textbox', { name: 'Your question' });
  const log = page.getByRole('log');
  await input.fill('First question');
  await input.press('Enter');
  await expect(log).toContainText('There is nothing to search yet.');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden();
  await input.fill('Second question');
  await input.press('Enter');
  release();
  await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  await expect(log.getByText('There is nothing to search yet.')).toHaveCount(2);
  await expect(log.getByText('Second question')).toBeVisible();
  await expect(input).toHaveValue('');
});
