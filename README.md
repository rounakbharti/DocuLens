# DocuLens

**See beyond your documents.**

DocuLens lets you upload your own documents (PDF, DOCX, TXT and Markdown) and ask questions about them in plain language. Each answer cites the page and passage it came from, and when the documents don't contain an answer, DocuLens says so instead of guessing.

> In active development. The project foundation is in place; document upload and chat are being built next.

## Tech stack

- **Web:** Next.js, React, Tailwind CSS
- **API:** Express 5, Zod, Pino
- **Tooling:** TypeScript, pnpm workspaces, Turborepo, Vitest, ESLint, Prettier

## Getting started

You need Node.js 22.13 or newer and pnpm (`corepack enable` sets it up).

```sh
pnpm install
cp .env.example .env
pnpm dev
```

The web app runs at http://localhost:3000 and the API at http://localhost:4000. The web app proxies `/api/*` to the API, so http://localhost:3000/api/health should return `{"status":"ok"}`.

## Scripts

| Command          | What it does                  |
| ---------------- | ----------------------------- |
| `pnpm dev`       | Run the web app and the API   |
| `pnpm build`     | Build every package           |
| `pnpm test`      | Run the tests                 |
| `pnpm lint`      | Lint every package            |
| `pnpm typecheck` | Type-check every package      |
| `pnpm format`    | Format the code with Prettier |

## Project structure

```
apps/web          Next.js frontend
apps/api          Express API
packages/shared   Zod schemas and types used by both
```
