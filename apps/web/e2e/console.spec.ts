import { expect, test, type Page } from '@playwright/test';
import { devUrl } from './dev-url';
import { signUp } from './sign-up';

/** Collects everything that a page complains about, such as HTML that differs from the server's. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

/** Loads a page from the development server, and waits until React has taken over. */
async function load(page: Page, path: string) {
  await page.goto(devUrl + path);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('button')].some((button) =>
      Object.keys(button).some((key) => key.startsWith('__reactProps')),
    ),
  );
  // Warnings come right after that.
  await page.waitForTimeout(300);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no page logs an error or a warning in ${colorScheme} mode`, async ({ page }) => {
    // The development server compiles each page when it is first asked for.
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme });
    await signUp(page);
    await page.getByLabel(/Choose files/).setInputFiles({
      name: 'Lease.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('The monthly rent is 900 dollars.'),
    });
    await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
    await page.getByRole('link', { name: 'Chat', exact: true }).click();
    await page.getByRole('textbox', { name: 'Your question' }).fill('What is the monthly rent?');
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(page).toHaveURL(/\/app\/chat\/[0-9a-f-]{36}$/);
    const conversation = new URL(page.url()).pathname;

    // The session cookie counts for every port.
    const problems = watch(page);
    for (const path of ['/app', '/app/chat', conversation, '/app/settings', '/']) {
      await load(page, path);
      expect(problems, path).toEqual([]);
    }
    // A theme that was chosen before is set by a script, ahead of React.
    await page.getByRole('button', { name: 'Switch between light and dark' }).click();
    await load(page, '/');
    await load(page, conversation);
    await page.context().clearCookies();
    for (const path of ['/login', '/signup']) await load(page, path);
    expect(problems).toEqual([]);
  });
}
