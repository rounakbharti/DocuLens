# DocuLens

**See beyond your documents.**

DocuLens lets you upload your own documents (PDF, DOCX, TXT and Markdown) and ask questions about them in plain language. Each answer cites the page and passage it came from, and when the documents don't contain an answer, DocuLens says so instead of guessing.

> In active development. Accounts and private storage are in place; document upload and chat are being built next.

## Tech stack

- **Web:** Next.js, React, Tailwind CSS
- **API:** Express 5, Zod, Pino
- **Database:** Postgres with pgvector, Drizzle ORM
- **Tooling:** TypeScript, pnpm workspaces, Turborepo, Vitest, Testcontainers, Playwright, ESLint, Prettier

## Getting started

You need Node.js 22.13 or newer, pnpm (`corepack enable` sets it up) and Docker.

```sh
pnpm install
cp .env.example .env
pnpm db:up
pnpm db:migrate
pnpm dev
```

The web app runs at http://localhost:3000 and the API at http://localhost:4000. The web app proxies `/api/*` to the API, so http://localhost:3000/api/health should return `{"status":"ok"}`.

## Accounts

Passwords are hashed with argon2id. A session is a random token in an `HttpOnly`, `SameSite=Lax` cookie, and the database stores only its hash, so logging out ends the session on the server too. The API accepts changes only from the web app's own origin and limits sign-up and login attempts by address and by email.

## Data isolation

Every table is protected by Postgres row-level security. The API connects as `doculens_app`, a role that cannot bypass it, and queries on user data run in a transaction tied to a single user. A query that forgets to filter by user still returns only that user's rows. Migrations run separately, as the schema owner.

## Scripts

| Command            | What it does                           |
| ------------------ | -------------------------------------- |
| `pnpm dev`         | Run the web app and the API            |
| `pnpm build`       | Build every package                    |
| `pnpm test`        | Run the tests, needs Docker            |
| `pnpm e2e`         | Run the browser tests, needs Docker    |
| `pnpm db:up`       | Start Postgres in Docker               |
| `pnpm db:migrate`  | Apply database migrations              |
| `pnpm db:generate` | Create a migration from schema changes |
| `pnpm db:studio`   | Browse the database                    |
| `pnpm lint`        | Lint every package                     |
| `pnpm typecheck`   | Type-check every package               |
| `pnpm format`      | Format the code with Prettier          |

To run only the tests that don't need Docker, use `pnpm --filter @doculens/api test:unit`.

The browser tests use the same ports as `pnpm dev`, so stop it first. Before the first run, install the browser with `pnpm --filter @doculens/web exec playwright install chromium`.

## Project structure

```
apps/web          Next.js frontend
apps/api          Express API
packages/shared   Zod schemas and types used by both
```
