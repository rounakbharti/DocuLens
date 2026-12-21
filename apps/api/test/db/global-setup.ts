import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../../src/db/migrations.js';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string;
    appUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('pgvector/pgvector:pg17').start();

  const adminUrl = container.getConnectionUri();
  const app = new URL(adminUrl);
  app.username = 'doculens_app';
  app.password = encodeURIComponent("it's a t%st");

  // Twice, to prove that running it again is harmless.
  await runMigrations({ adminUrl, appUrl: app.href });
  await runMigrations({ adminUrl, appUrl: app.href });

  project.provide('adminUrl', adminUrl);
  project.provide('appUrl', app.href);

  return async () => {
    await container.stop();
  };
}
