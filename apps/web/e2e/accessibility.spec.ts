import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signUp } from './sign-up';
import { chooseTheme } from './theme';

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.map(({ id, nodes }) => ({ id, at: nodes.map(({ html }) => html) }));
  expect(found, page.url()).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`in ${theme} mode`, () => {
    // Colors are measured, so nothing may be fading in or pulsing meanwhile.
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    test('the main pages have no accessibility problems', async ({ page }) => {
      await chooseTheme(page, theme);
      for (const path of ['/', '/login', '/signup', '/nowhere']) {
        await page.goto(path);
        await expectNoViolations(page);
      }

      await signUp(page);
      await expectNoViolations(page);
      const files = page.getByLabel(/Choose files/);
      await files.setInputFiles([
        { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') },
        {
          name: 'Lease.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('The monthly rent is 900 dollars. The parking quota is 3 cars.'),
        },
      ]);
      await expect(page.getByRole('list', { name: 'Your documents' })).toContainText('Ready');
      await expectNoViolations(page);
      await page.getByRole('button', { name: 'Lease', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Summary' })).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole('button', { name: 'Close' }).click();

      await page.getByRole('link', { name: 'Chat', exact: true }).click();
      const input = page.getByRole('textbox', { name: 'Your question' });
      await expect(input).toBeVisible();
      await expectNoViolations(page);
      for (const question of ['What is the monthly rent?', 'What is the parking quota?']) {
        await input.fill(question);
        await input.press('Enter');
        await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden();
      }
      await expect(page.getByText('The free AI quota for the day ran out.')).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole('button', { name: /^Source 1/ }).click();
      await expect(page.getByRole('dialog').locator('mark')).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole('button', { name: 'Close' }).click();

      await page.getByRole('link', { name: 'Settings' }).click();
      await expect(page.getByRole('heading', { name: 'AI usage today' })).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole('button', { name: 'Delete account' }).click();
      await expectNoViolations(page);
    });
  });
}

test('everything can be reached with the keyboard', async ({ page }) => {
  await signUp(page);
  await page.goto('/app/settings');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#content$/);

  await page.goto('/app/settings');
  const open = page.getByRole('button', { name: 'Delete account' });
  await open.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // The focus stays inside, apart from the browser's own controls.
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    const outside = await page.evaluate(
      () => !document.activeElement?.closest('dialog') && document.activeElement !== document.body,
    );
    expect(outside).toBe(false);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});
