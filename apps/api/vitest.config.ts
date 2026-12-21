import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      {
        // Needs Docker: runs against a throwaway Postgres container.
        test: {
          name: 'db',
          include: ['test/db/**/*.test.ts'],
          globalSetup: './test/db/global-setup.ts',
        },
      },
    ],
  },
});
