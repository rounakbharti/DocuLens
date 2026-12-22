import { defineConfig, devices } from '@playwright/test';
import { devUrl } from './e2e/dev-url';

// Runs the production build against an API with its own throwaway database. These are the ports
// `pnpm dev` uses too. Set both variables to run the tests next to it.
const webUrl = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Machines that run other things at the same time can take a while to process an upload.
  expect: { timeout: 10_000 },
  // On GitHub, failures also show up as annotations of the run.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: webUrl, trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: [
    {
      command: 'pnpm --filter @doculens/api start:e2e',
      url: `${apiUrl}/health`,
      env: { WEB_ORIGIN: webUrl, API_URL: apiUrl },
      timeout: 180_000,
      stdout: 'pipe',
    },
    {
      command: `pnpm start --port ${new URL(webUrl).port}`,
      url: webUrl,
      env: { API_URL: apiUrl },
      timeout: 60_000,
    },
    {
      command: `pnpm exec next dev --port ${new URL(devUrl).port}`,
      url: devUrl,
      env: { API_URL: apiUrl },
      timeout: 60_000,
    },
  ],
});
