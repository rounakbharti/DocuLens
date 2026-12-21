import { defineConfig } from 'drizzle-kit';
import { loadEnvFile } from './src/config/env.js';

loadEnvFile();

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  dbCredentials: { url: process.env.DATABASE_ADMIN_URL ?? '' },
});
