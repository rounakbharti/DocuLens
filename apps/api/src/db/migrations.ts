import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const APP_ROLE = 'doculens_app';
const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

interface MigrationUrls {
  /** Connects as the schema owner. */
  adminUrl: string;
  /** The API's connection string. Its password is given to the app role. */
  appUrl: string;
}

async function assertCanBypassRls(client: pg.Client) {
  const { rows } = await client.query<{ ok: boolean }>(
    'select rolsuper or rolbypassrls as ok from pg_roles where rolname = current_user',
  );
  if (!rows[0]?.ok) {
    throw new Error('DATABASE_ADMIN_URL needs a role with BYPASSRLS, the login lookups rely on it');
  }
}

async function enableAppLogin(client: pg.Client, password: string) {
  const { rows } = await client.query<{ unsafe: boolean; statement: string }>(
    `select rolsuper or rolbypassrls as unsafe,
            format('alter role %I login password %L', rolname, $2::text) as statement
       from pg_roles where rolname = $1`,
    [APP_ROLE, password],
  );
  const role = rows[0];
  if (!role) throw new Error(`Role ${APP_ROLE} was not created`);
  if (role.unsafe)
    throw new Error(`Role ${APP_ROLE} must not be able to bypass row-level security`);
  await client.query(role.statement);
}

/** Applies pending migrations, then lets the app role log in. Safe to run repeatedly. */
export async function runMigrations({ adminUrl, appUrl }: MigrationUrls): Promise<void> {
  const app = new URL(appUrl);
  if (app.username !== APP_ROLE || !app.password) {
    throw new Error(`DATABASE_URL must use the ${APP_ROLE} role and include a password`);
  }

  const password = decodeURIComponent(app.password);

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await assertCanBypassRls(client);
    await migrate(drizzle(client), { migrationsFolder });
    await enableAppLogin(client, password);
  } finally {
    await client.end();
  }
}
