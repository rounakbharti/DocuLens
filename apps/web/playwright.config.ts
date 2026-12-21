import { defineConfig, devices } from '@playwright/test';

const webUrl = 'http://localhost:3000';

// Runs the production build against an API with its own throwaway database. Uses the same ports
// as `pnpm dev`, because the web build has the API's address built in.
export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: webUrl, trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: [
    {
      command: 'pnpm --filter @doculens/api start:e2e',
      url: 'http://localhost:4000/health',
      timeout: 180_000,
      stdout: 'pipe',
    },
    { command: 'pnpm start', url: webUrl, timeout: 60_000 },
  ],
});
