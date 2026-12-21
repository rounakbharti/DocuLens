import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      {
        // Calls the real AI services. `test` leaves it out.
        test: { name: 'live', include: ['test/live/**/*.test.ts'] },
      },
      {
        // Needs Docker: runs against a throwaway Postgres container.
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          // The tests share a database, and with it the job queue.
          fileParallelism: false,
          globalSetup: './test/integration/global-setup.ts',
        },
      },
    ],
  },
});
