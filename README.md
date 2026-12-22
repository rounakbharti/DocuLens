# DocuLens

**See beyond your documents.**

DocuLens lets you upload your own documents (PDF, DOCX, TXT and Markdown) and ask questions about them in plain language. Each answer cites the page and passage it came from, and when the documents don't contain an answer, DocuLens says so instead of guessing.

> In active development. Accounts, the document library with versions, document processing, chat with citations and permanent deletion are in place.

## Tech stack

- **Web:** Next.js, React, Tailwind CSS, react-markdown
- **API:** Express 5, Zod, Multer, pdf.js, Mammoth, Pino
- **AI:** Voyage AI for embeddings and reranking, Google Gemini for answers, summaries and scanned pages
- **Database:** Postgres with pgvector, Drizzle ORM, pg-boss for background jobs
- **Tooling:** TypeScript, pnpm workspaces, Turborepo, Vitest, Testcontainers, Playwright, ESLint, Prettier

## Getting started

You need Node.js 22.13 or newer, pnpm (`corepack enable` sets it up) and Docker.

```sh
pnpm install
cp .env.example .env   # then add the two API keys
pnpm db:up
pnpm db:migrate
pnpm dev
```

The web app runs at http://localhost:3000 and the API at http://localhost:4000. The web app proxies `/api/*` to the API, so http://localhost:3000/api/health should return `{"status":"ok"}`. It responds with 503 when the API can't reach the database.

## Accounts

Passwords are hashed with argon2id. A session is a random token in an `HttpOnly`, `SameSite=Lax` cookie, and the database stores only its hash, so logging out ends the session on the server too. The API accepts changes only from the web app's own origin and limits sign-up and login attempts by address and by email.

## Documents

PDF, DOCX, TXT and Markdown files up to 20 MB and 500 pages are accepted. The API checks the content of a file, not only its name, and refuses damaged or password-protected PDFs, PDFs that take too long to open, and Word documents that unpack to more than 200 MB. Uploading a file again is detected, and a file with a known name can be added as a new version. The file and the job that processes it are saved in one transaction, so neither can exist without the other. Each user can store 50 documents and 200 MB.

## Processing

A background worker turns each upload into passages that can be searched and cited:

1. **Extract.** Text comes out as Markdown. For PDFs, lines, paragraphs, columns, headings and regular tables are worked out from the position and size of the text, and repeated headers and footers are removed. Every page keeps its number.
2. **Look.** Gemini transcribes the pages where that isn't enough: scans, and tables with merged, empty or wrapped cells. If the PDF also has text for such a page, at least 90% of its numbers and 80% of its longer words have to be in the transcription, or the text is used instead. Values next to an empty cell are put back in the column that the PDF has them in, because models tend to shift those. Up to 60 pages of a document are read this way, five in a request. The details of a document say which pages were read from an image or may have mistakes.
3. **Split.** Passages of about 600 tokens follow the headings and overlap slightly. Tables stay whole and are filed under their caption. Long ones are split between rows, and the header is repeated there and on every page that the table runs over.
4. **Summarise.** The smaller Gemini model describes the document and suggests questions, from its beginning and its headings.
5. **Embed.** Voyage embeds each passage together with the document's title, the section and the first sentence of the summary, so a passage makes sense without the text around it.
6. **Activate.** The new passages replace those of the previous version in one transaction. Until then, and if anything fails, the previous version stays in use.

Failed jobs are tried again three times, also when the process was killed. After that the document shows an error and can be retried. If only the summary fails, the document is still usable. For a scan there is no text to compare with, so check important numbers in the original.

After a change to these steps, `pnpm reindex --user <email>` or `pnpm reindex --all` processes documents again while the API is running. They stay searchable in the meantime, new uploads go first, and earlier answers stay linked to their passages.

Requests to Voyage are paced to stay within the account's rate limit. Without a payment method that is 3 requests and 10,000 tokens a minute, or roughly 15 pages a minute. For accounts with higher limits, raise `VOYAGE_REQUESTS_PER_MINUTE` and `VOYAGE_TOKENS_PER_MINUTE`.

## Chat

Each question goes through the same steps:

1. **Understand.** A follow-up such as "and the deposit?" is first written out as a full question by the smaller Gemini model, for the search only.
2. **Search.** Passages are found by meaning (pgvector) and by words (Postgres full-text search), and the two rankings are combined with reciprocal rank fusion. Only the current version of each document is searched, and the search can be limited to chosen documents.
3. **Rerank.** Voyage reranks the best 30 passages. Up to eight go to the model, with at most four from one document if others match too. If even the best one scores below `GATE_THRESHOLD`, the model isn't asked and DocuLens says that it couldn't find an answer.
4. **Answer.** Gemini answers in sentences, each with a word-for-word quote from a passage. If documents disagree, it gives each answer with its own source.
5. **Check.** Before a sentence is shown, the API looks up its quotes in the passages and checks that every number in the sentence is also in a quote. If one is missing, the quote is extended to the whole sentence it was taken from, and checked again. For a quote from a table, the header of a column counts too, but only for the values below it, and so does a year in its caption. Amounts, dates and times may be written differently, as in "$1,250" and "1250 dollars", but not have another value. Other sentences are left out. If none are left, DocuLens says that it couldn't find an answer and offers the closest passages, marked as not being one.

The only sentence allowed without a quote has a fixed form, "The documents don't say …", and appears only next to a proven one. It can't contain numbers that aren't in the question.

These checks prove that the quotes are real and the numbers match them. They don't prove that a sentence draws the right conclusion, which is why a click on a citation opens the passage with the quote highlighted.

Documents can contain text that tries to steer the model. Passages are therefore marked as data in the prompt and can't close that mark, and an answer still has to pass the checks above. Answers are shown without raw HTML or images, so they can't send anything elsewhere by being displayed.

The threshold of 0.35 comes from trying 23 questions on two documents. For the 13 that had an answer, the best passage scored 0.47 or more. For the 10 that had none, it scored between 0.25 and 0.49, and 7 of them were below the threshold. The scores overlap, so the threshold is low on purpose: it only stops questions that have little to do with the documents, and the later steps deal with the rest. The gate is skipped when Voyage's rate limit leaves no room to score every passage.

Answers are streamed as server-sent events. Closing the page or pressing Stop ends the request to the model and keeps what was written so far. The last three answered questions of a conversation are passed along, so follow-up questions work.

Each user can ask 10 questions a minute and 200 a day. When Voyage's rate limit is used up, a question is answered without reranking. If the search by meaning would have to wait more than 20 seconds for it, only the word search is used. On an account without a payment method, expect about one reranked question a minute. If the main Gemini model is overloaded or slow, `gemini-3.5-flash-lite` takes over.

## The free AI quota

The free tier of Gemini allows a fixed number of requests a day for each model, shared by everyone who uses the same key. A new day starts at midnight in California. DocuLens is careful with them:

- When one model has no requests left, the other one takes over until the next day.
- When both are used up, the chat says so and when answers resume, and offers to try again. Documents that need Gemini wait with the status "Waiting for AI quota" and go on by themselves. A missing summary doesn't hold a document up.
- A question that was answered before gets the same answer without a new request, as long as the documents it was asked about still have the same versions. This works per user and across conversations. A follow-up that refers to what was said before is only reused after the same conversation.
- The settings show how many requests were made today. The counts contain nothing about who made them.

## Quality

`pnpm eval` asks 79 questions about ten made-up files and checks the answers. In the latest run, 77 passed on every count: 96.6% of the answers were correct, every answer cited the expected page, and none of the unanswerable questions got a made-up answer. The other two were answered with "I couldn't find this" although the documents have the answer. How it works, and what the numbers don't say, is in [apps/api/eval](apps/api/eval/README.md).

## Versions and deletion

A new version is processed while the previous one stays in use. Once it is ready, answers come from the new one only. Earlier answers keep the quote and the number of the version they were based on. Old versions can be deleted in the details of a document.

Deleting is permanent and happens in one transaction:

- **A document** goes with all its versions, files, passages, search data and queued jobs. Past answers stay, but their sources only say "Source deleted", without the name or the quote. An answer can repeat what the document said, so there is an option to delete the conversations with it.
- **A conversation** goes with its messages and quotes.
- **An account** goes with everything in it, after entering the email and password again.

If a document is being processed or quoted in an answer at that moment, nothing of it is saved afterwards. A test checks all of this: it uploads a document with a random word, asks about it, deletes it, and then looks for that word in every column of every table, the job queue and the logs.

Postgres itself takes longer to forget. Deleted rows stay in its data files until a vacuum, which runs automatically, and the space is overwritten later. The write-ahead log and any backups keep them until those expire.

## Data isolation

Every table with user data is protected by Postgres row-level security. The API connects as `doculens_app`, a role that cannot bypass it, and queries on user data run in a transaction tied to a single user. A query that forgets to filter by user still returns only that user's rows. Migrations run separately, as the schema owner.

## Operations

Logs are JSON lines with ids, timings and token counts, never questions, answers, file names or passages. Each request gets an id, which is also in the `X-Request-Id` header of the response. On `SIGTERM`, the API stops accepting requests, gives answers 10 seconds and documents 15 seconds to finish, and closes its connections. Documents that aren't done by then are processed again after the restart.

## Scripts

| Command            | What it does                           |
| ------------------ | -------------------------------------- |
| `pnpm dev`         | Run the web app and the API            |
| `pnpm build`       | Build every package                    |
| `pnpm start`       | Build and run both for production      |
| `pnpm test`        | Run the tests, needs Docker            |
| `pnpm test:live`   | Try the AI services with your keys     |
| `pnpm e2e`         | Run the browser tests, needs Docker    |
| `pnpm eval`        | Measure the quality of the answers     |
| `pnpm db:up`       | Start Postgres in Docker               |
| `pnpm db:migrate`  | Apply database migrations              |
| `pnpm db:generate` | Create a migration from schema changes |
| `pnpm reindex`     | Process documents again                |
| `pnpm db:studio`   | Browse the database                    |
| `pnpm lint`        | Lint every package                     |
| `pnpm typecheck`   | Type-check every package               |
| `pnpm format`      | Format the code with Prettier          |

Apart from `test:live`, the tests use stand-ins for the AI services and need no keys. To run only the tests that don't need Docker, use `pnpm --filter @doculens/api test:unit`.

The browser tests also check the main pages with axe, in light and dark mode. They use the same ports as `pnpm dev`. Stop it first, or set `WEB_ORIGIN` and `API_URL` to other local addresses. Before the first run, install the browser with `pnpm --filter @doculens/web exec playwright install chromium`.

## Project structure

```
apps/web          Next.js frontend
apps/api          Express API
packages/shared   Zod schemas and types used by both
```
