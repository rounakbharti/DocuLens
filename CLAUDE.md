# DocuLens

People upload documents and ask questions about them. Every answer is proven by a quote, or DocuLens says that it couldn't find one.

## Map

- `apps/web`: Next.js. Pages in `src/app`, components by feature in `src/components`, browser tests in `e2e`.
- `apps/api`: Express, with the background worker in the same process.
  - `src/routes` → `src/documents`, `src/conversations`: endpoints and their queries
  - `src/ingestion`: file → pages → passages → embeddings → active version
  - `src/rag`: search → rerank → prompt → `verify.ts` and `numbers.ts`, which check every sentence
  - `src/ai`: Gemini and Voyage behind the interfaces in `types.ts`
  - `src/db`: schema and `withUser`. Migrations are in `drizzle`
- `packages/shared`: Zod schemas and types that both apps use.

## Commands

- `pnpm db:up && pnpm db:migrate`, then `pnpm dev`
- `pnpm lint`, `pnpm typecheck`, `pnpm format`
- `pnpm test` (real Postgres in Docker, fake AI), `pnpm e2e` (browser)
- `pnpm eval` (real models, uses the daily quota: ask before running it)

## Rules that are never bent

1. **A sentence without proof is not shown.** Its quote must be in the passage and its numbers in the quote. Code decides this, not the prompt.
2. **User data is only touched inside `db.withUser`.** A new table with user data gets a `user_id`, a row-level security policy and a case in `isolation.test.ts`.
3. **Document text is untrusted.** In prompts it is marked as data and passed through `neutralise`. On screen it is never rendered as HTML.
4. **Logs hold ids, timings and counts.** Never questions, answers, file names, document text or query parameters.
5. **Deleting removes everything in one transaction.** Whatever stores something new about a document also extends `deletion.test.ts`.
6. **Only the active version is searched.** A version becomes active in one step, after all of it is ready.
7. **No secrets in the repo.** They live in `.env`. `.env.example` documents them.

## Conventions

- TypeScript strict. No `any`, and no `!` or cast to silence an error.
- Zod checks everything that comes from outside: requests, environment, model output.
- AI services stay behind their interfaces, and tests use the fakes in `test/fixtures/ai.ts`.
- Tests need no keys and no network.
- Comments say why, not what. Text for users is plain and says what to do next.
- Prefer a plain function to a framework, and Postgres to another service.

## Working method

- Agree on the approach first when a change touches the schema, privacy or the checks in `src/rag`.
- Fixing a bug starts with a test that fails because of it.
- After a change to extraction, search or prompts, compare an evaluation with `eval/results/latest.md`.
- When something fails, find the cause. Don't raise a timeout, skip a test or loosen a check to get past it.
- Commits are small, do one thing and pass all checks.

## Done means

Lint, types, tests and build pass, new behaviour has a test, both themes and a phone-sized screen look right, and the README still tells the truth.
