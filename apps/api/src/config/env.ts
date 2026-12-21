import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const envSchema = z.object({
  DATABASE_URL: postgresUrl,
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Proxies in front of the API, used to find the client's address for rate limiting.
  // The web app is one, since it forwards /api requests.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  // Browsers send origins without a trailing slash, so normalise to match.
  WEB_ORIGIN: z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin),
});

const migrationEnvSchema = z.object({
  DATABASE_URL: postgresUrl,
  DATABASE_ADMIN_URL: postgresUrl,
});

export type Env = z.infer<typeof envSchema>;
export type MigrationEnv = z.infer<typeof migrationEnvSchema>;

type EnvSource = Record<string, string | undefined>;

function parse<T extends z.ZodType>(schema: T, source: EnvSource): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export const parseEnv = (source: EnvSource): Env => parse(envSchema, source);
export const parseMigrationEnv = (source: EnvSource): MigrationEnv =>
  parse(migrationEnvSchema, source);

/** Reads the root .env when there is one. Variables that are already set win. */
export function loadEnvFile(): void {
  const envFile = fileURLToPath(new URL('../../../../.env', import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

export function loadEnv(): Env {
  loadEnvFile();
  return parseEnv(process.env);
}
