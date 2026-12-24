<div align="center">

<img src="docs/logo.svg" width="84" alt="">

# DocuLens

**See beyond your documents.**

Upload your PDFs, Word files and notes, and ask them questions.<br>
Every answer shows the exact sentence that proves it. If there is none, DocuLens says so.

[![CI](https://github.com/rounakbharti/DocuLens/actions/workflows/ci.yml/badge.svg)](https://github.com/rounakbharti/DocuLens/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-444444?logo=express&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-17_+_pgvector-4169e1?logo=postgresql&logoColor=white)

[Live demo](#live-demo-and-video) · [Architecture](#system-architecture) · [Run it](#run-it) · [How it works](#how-it-works) · [Quality](#quality) · [Decisions](#decisions-and-trade-offs) · [Not built](#what-i-chose-not-to-build) · [Risks](#the-biggest-risks) · [AI setup](#ai-setup)

</div>

## Live demo and video

<div align="center">

[![Open the live app](https://img.shields.io/badge/Open_the_live_app-16a34a?style=for-the-badge)](https://doculens-lilac.vercel.app)
[![Watch the demo](https://img.shields.io/badge/%E2%96%B6_Watch_the_demo-7c3aed?style=for-the-badge)](https://drive.google.com/file/d/1YL-K2vyWgLXwCBAKRQ3OkHwHuPbNW0MY/view?usp=sharing)

The video is a walk through the app, and the decision I'd defend hardest

</div>

> [!NOTE]
> The first visit to the live app can take about a minute. Its backend runs on a free hosting plan that goes to sleep when nobody uses it, and has to wake up first. After that, it responds normally.

## System architecture

<div align="center">

<img src="docs/architecture.png" width="100%" alt="The system architecture: browser, web app, API, document processing, question answering, Postgres and the AI services">

From the upload (U1 to U7) and the question (Q1 to Q8) to an answer that is proven by a quote. Click the diagram to enlarge it.

</div>

## The app

<table>
<tr>
<td colspan="2"><img src="docs/screenshots/landing.webp" width="100%" alt="The landing page, with a lens that brings the text of a contract into focus"></td>
</tr>
<tr>
<td colspan="2" align="center"><b>Home page</b></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/answers.webp" alt="Two answers with their sources, and a question that the documents don't answer"></td>
<td width="50%"><img src="docs/screenshots/source.webp" alt="The source of an answer, with the quoted table row highlighted"></td>
</tr>
<tr>
<td align="center"><b>Answers</b> with sources, or an honest “I couldn't find this”</td>
<td align="center"><b>Proof</b> in one click, here a row of a table on page 2</td>
</tr>
<tr>
<td colspan="2"><img src="docs/screenshots/library.webp" width="100%" alt="The document library, with a card for each file"></td>
</tr>
<tr>
<td colspan="2" align="center"><b>Document library</b></td>
</tr>
</table>

## What users asked for, and what they get

| Users said                                        | In DocuLens                                                                                                                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “A wrong answer is worse than no answer”          | Every sentence needs a word-for-word quote that is really in the document, and every number in it has to be in that quote. Anything else is dropped before it's shown. |
| “I need to see where each answer came from”       | Numbered sources open the page and the passage, with the quote highlighted.                                                                                            |
| “Nobody else should ever see them”                | Postgres itself separates users with row-level security. A query that forgets to filter still returns only your rows.                                                  |
| “I can't have answers coming from the old one”    | A new version replaces the old one in a single step. Only the current version is searched.                                                                             |
| “Long PDFs full of tables, not neat text”         | Tables are rebuilt from the layout of the page. Scans and difficult tables are read as images and compared with the text.                                              |
| “Half my documents were written by other people”  | Document text is treated as data, never as instructions, and an answer still has to pass the quote check.                                                              |
| “When I delete something, I expect it to be gone” | One transaction removes the file, its passages, search data, jobs and quotes. A test then searches the whole database for what's left.                                 |

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer, [pnpm](https://pnpm.io) (`corepack enable` sets it up), Docker, and two free API keys: one for [Gemini](https://aistudio.google.com/apikey) and one for [Voyage AI](https://dashboard.voyageai.com).

```sh
git clone https://github.com/rounakbharti/DocuLens.git && cd DocuLens
cp .env.example .env    # add GEMINI_API_KEY and VOYAGE_API_KEY
pnpm install
pnpm start              # starts the database, updates its schema, builds and runs everything
```

Then open **http://localhost:3000**, create an account and upload a document.

> [!NOTE]
> On the free plan, Voyage allows three requests a minute. A long document or several files at once can take a few minutes.

### All commands

| Command            | What it does                                                     |
| ------------------ | ---------------------------------------------------------------- |
| `pnpm start`       | Start the database, apply migrations, build and run everything   |
| `pnpm dev`         | Run both apps and reload on changes, after `db:up`, `db:migrate` |
| `pnpm test`        | Unit and integration tests, needs Docker but no keys             |
| `pnpm e2e`         | Browser tests, needs Docker but no keys                          |
| `pnpm eval`        | Measure the quality of the answers with the real models          |
| `pnpm test:live`   | Try the AI services with your keys                               |
| `pnpm lint`        | Lint every package                                               |
| `pnpm typecheck`   | Type-check every package                                         |
| `pnpm format`      | Format the code                                                  |
| `pnpm db:up`       | Start Postgres in Docker                                         |
| `pnpm db:migrate`  | Apply migrations                                                 |
| `pnpm db:generate` | Create a migration from schema changes                           |
| `pnpm reindex`     | Process documents again after a change to processing             |

> [!TIP]
> Before the first `pnpm e2e`, install its browser with `pnpm --filter @doculens/web exec playwright install chromium`. It uses the same ports as the app, so stop that first, or set `WEB_ORIGIN` and `API_URL` to other local addresses.

## How it works

### When you upload a file

A background job turns it into passages that can be searched and cited.

1. **Read** the text page by page, and rebuild columns, headings and tables from the layout. Scans and complicated tables go to Gemini as images.
2. **Split** at headings into passages of about 600 tokens. Tables stay whole, and long ones repeat their header.
3. **Describe and embed** each passage together with its title and section, so that it makes sense alone.
4. **Switch** to the new version in one transaction. Until then, and if anything fails, the old one stays in use.

### When you ask a question

The model only gets to write what the documents can prove.

```mermaid
flowchart TD
    Q([Question]) --> S["Search by meaning and by words"]
    S --> R["Rerank, keep the best 8"]
    R --> E{"Relevant<br/>enough?"}
    E -- no --> N(["“I couldn't find this”"])
    E -- yes --> L["Gemini writes sentences, each with a quote"]
    L --> C{"Quote and numbers<br/>in the document?"}
    C -- "yes" --> O(["Shown with its source"])
    C -- "no, sentence dropped" --> N
```

### Data model

| Table                             | Holds                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------- |
| `users`, `sessions`               | Accounts, with argon2id password hashes and hashed session tokens               |
| `documents`                       | One row per document, pointing to the version in use                            |
| `document_versions`, `file_blobs` | Status, summary and page count of each version, and the original file           |
| `chunks`                          | Passages with their pages and section, a 1024-dimension vector and a word index |
| `conversations`, `messages`       | Questions and answers                                                           |
| `citations`                       | The quote behind each sentence, linked to its passage and version               |

Every table with user data carries the `user_id`, also in its foreign keys, and has a row-level security policy.

The details, such as limits, retries, quotas and how numbers are compared, are in [docs/how-it-works.md](docs/how-it-works.md).

## Tech stack

| Part        | Built with                                                                              |
| ----------- | --------------------------------------------------------------------------------------- |
| **Web**     | Next.js 16, React 19, Tailwind CSS 4, react-markdown                                    |
| **API**     | Express 5, Zod, server-sent events, pdf.js, Mammoth, Pino                               |
| **Data**    | Postgres 17 with pgvector and row-level security, Drizzle ORM, pg-boss                  |
| **AI**      | Google Gemini for answers and scans, Voyage AI for embeddings and reranking             |
| **Testing** | Vitest, Testcontainers, Playwright, axe                                                 |
| **Tooling** | TypeScript in strict mode, pnpm workspaces, Turborepo, ESLint, GitHub Actions, gitleaks |

## Quality

`pnpm eval` asks the real pipeline 88 questions about twelve made-up files: facts, table cells, scans, follow-ups, conflicting documents, old versions, planted instructions, other users' files, and questions that have no answer.

| Measure                                    | Result                  |
| ------------------------------------------ | ----------------------- |
| Questions passed on every count            | **88 of 88**            |
| Correct answers                            | **100%**                |
| Answers that cite the expected page        | **100%**                |
| Made-up answers to unanswerable questions  | **0**                   |
| Answers with a wrong or missing fact       | **0**                   |
| Answers with something from an old version | **0**                   |
| Time to the full answer                    | 3.5 s median, 9.8 s p95 |

> [!NOTE]
> This doesn't mean that it is always right. I improved the app while looking at these same questions, so expect somewhat lower scores on new ones, and answers vary a little from run to run. The questions, the scoring and the results are in [apps/api/eval](apps/api/eval/README.md).

**359 unit and integration tests**, the latter against a real Postgres, cover user isolation, deletion, versions, extraction and the quote check. **28 browser tests** go through the app as a user would, and check accessibility and the browser console in both themes. CI runs all of them, plus a search for secrets in the whole history.

## Decisions and trade-offs

| Decision                                                | Why                                                                                                    | What it costs                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| **Check every quote and number in code**                | A prompt can ask a model to be honest. Only code can make sure that a quote exists.                    | True sentences are sometimes dropped, and it can say “I couldn't find this” too often          |
| **Postgres for everything**: vectors, text, files, jobs | One transaction can switch a version or delete every trace. Two systems could disagree.                | Files make the database larger. Beyond some size they belong in object storage                 |
| **Row-level security** under the app's own checks       | Privacy doesn't depend on every query being right                                                      | Each request needs a transaction, and migrations need a second role                            |
| **Search by meaning and by words**, then rerank         | Meaning finds other wordings, words find names and codes. Reranking sorts out what only looks similar. | One more service, with a rate limit of its own                                                 |
| **Stop early** when no passage is relevant enough       | The model can't invent an answer to a question it never gets                                           | The threshold is a judgement, set low so that it rarely blocks a good question                 |
| **Read only difficult pages as images**                 | Text from the file is exact and free. Models misread digits.                                           | A scan has nothing to compare with, so the app points out which pages were read this way       |
| **Free tiers** of Gemini and Voyage                     | Anyone can run it without paying                                                                       | Daily limits, and Google may use what is sent on the free tier. Real documents need a paid key |
| **Own login** with argon2id and server-side sessions    | Small, no third party sees the users, and logging out really ends a session                            | No password reset yet                                                                          |

> [!IMPORTANT]
> **The one I'd defend hardest** is checking quotes in code. It makes some answers shorter than they could be, but it turns “trust the model” into something that can be tested.

## What I chose not to build

| Left out                                   | Why                                                                                                   |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Sharing documents, teams and roles         | Privacy was the clearest request. Sharing needs its own rules and is easier to add than to take back  |
| Password reset and email verification      | They need an email service. First on the list before a public launch                                  |
| Spreadsheets, slides, photos and web pages | PDF, Word and text cover the documents that users described. Doing those well came first              |
| Answers from general knowledge or the web  | It would blur the one promise that matters: everything comes from your documents                      |
| An agent or RAG framework                  | The steps are few and each has to be checked. Plain functions are easier to test and to read          |
| A separate vector database                 | pgvector is enough for a library of this size, and a second store would make deleting harder to prove |

## The biggest risks

1. **A real quote with a wrong conclusion.** The checks prove that a quote exists and its numbers match, not that the sentence reads it correctly. That's why the source is always one click away.
2. **Misread scans.** Without a text layer there is nothing to compare with. The app says which pages were read as images, but people may not look.
3. **Documents leave the building.** Text goes to Gemini and Voyage to be processed. The free tier is for trying it out. Real use needs paid plans that don't train on customers' data.
4. **Depending on two AI services.** Limits, outages and changed models all affect answers. There is a fallback model, and the evaluation shows when a change makes things worse.
5. **Instructions hidden in documents.** They are marked as data and the output is checked, but no defence against this is complete.
6. **Scale.** API and worker share a process, and files are in the database. Both are fine for a first version, and the first things to separate.

## AI setup

I built this with [Claude Code](https://claude.com/claude-code). [CLAUDE.md](CLAUDE.md) sums up the rules the work followed.

- **Plan first.** The architecture, the trust checks and the build order were settled before the first line of code. Each step was finished, tested and tried in the browser before the next one.
- **Rules that tools enforce.** Strict types, row-level security, tests against a real database and CI catch what a review can miss.
- **Measure, don't guess.** Changes to search and prompts were judged with the evaluation, not by a few nice answers.

The prompts that DocuLens itself uses are in the code, next to what checks their output: [answering](apps/api/src/rag/prompt.ts), [follow-up questions](apps/api/src/rag/follow-up.ts), [reading scans](apps/api/src/ingestion/extract/read-visually.ts) and [summaries](apps/api/src/ingestion/summary.ts).

**Where the AI was wrong.** It wrote an error logger that looked careful: request bodies, headers and query strings were all left out. But when a database query fails, the ORM puts the query's values into the error message, and that was logged. A failed sign-up could have written an email address and a password hash to the logs. It was caught while the sign-up was being built, by looking at what a failed query really contains instead of trusting that the logger was safe. The logger now records the cause without the values ([8715f12](https://github.com/rounakbharti/DocuLens/commit/8715f12)), and [a test](apps/api/test/unit/app.test.ts) makes sure it stays that way.

## Project structure

```
apps/
  web/                 Next.js app
    src/app            pages
    src/components     chat, documents, landing page
    e2e                browser tests
  api/                 Express API and background worker
    src/ai             Gemini and Voyage clients, rate limits, quotas
    src/ingestion      reading, splitting and embedding documents
    src/rag            search, prompt, quote and number checks
    src/db             schema and the client that is bound to one user
    drizzle            migrations, including the security policies
    eval               evaluation: files, questions, scoring, results
packages/
  shared/              Zod schemas and types used by both
```
