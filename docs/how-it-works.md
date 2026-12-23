# How it works, in detail

The short version is in the [README](../README.md#how-it-works).

## How a document is processed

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

## How a question is answered

Each question goes through the same steps:

1. **Understand.** A follow-up such as "and the deposit?" is first written out as a full question by the smaller Gemini model. It is used for the search, and tells the answering model exactly what is meant.
2. **Search.** Passages are found by meaning (pgvector) and by words (Postgres full-text search), and the two rankings are combined with reciprocal rank fusion. Only the current version of each document is searched, and the search can be limited to chosen documents.
3. **Rerank.** Voyage reranks the best 30 passages. Up to eight go to the model, with at most four from one document if others match too. If even the best one scores below `GATE_THRESHOLD`, the model isn't asked and DocuLens says that it couldn't find an answer.
4. **Answer.** Gemini answers in sentences, each with a word-for-word quote from a passage. If it finds no answer to a yes or no question although the best passage scores 0.6 or more, it is asked once more, because smaller models sometimes overlook one. If documents disagree, it gives each answer with its own source. If a passage has a section about fines, the prompt points that out, so that "parking without a permit costs 40 euros" doesn't come across as a price.
5. **Check.** Before a sentence is shown, the API looks up its quotes in the passages and checks that every number in the sentence is also in a quote. If one is missing, the quote is extended to the whole sentence it was taken from, and checked again. For a quote from a table, the header of a column counts too, but only for the values below it, and so does the year in its caption, unless the row has a year of its own. A number from the question also counts if it is in a range of the quote that is about the same thing, so the row "2 to 5 years" proves an answer about 3 years, but "more than 5 years" doesn't. Amounts, dates and times may be written differently, as in "$1,250" and "1250 dollars", but not have another value. Other sentences are left out. If none are left, DocuLens says that it couldn't find an answer and offers the closest passages, saying that no answer could be confirmed from them.

The only sentence allowed without a quote has a fixed form, "The documents don't say …", and appears only next to a proven one. It can't contain numbers that aren't in the question.

These checks prove that the quotes are real and the numbers match them. They don't prove that a sentence draws the right conclusion, which is why a click on a citation opens the passage with the quote highlighted.

Documents can contain text that tries to steer the model. Passages are therefore marked as data in the prompt and can't close that mark, and an answer still has to pass the checks above. Answers are shown without raw HTML or images, so they can't send anything elsewhere by being displayed.

The threshold of 0.35 comes from trying 23 questions on two documents. For the 13 that had an answer, the best passage scored 0.47 or more. For the 10 that had none, it scored between 0.25 and 0.49, and 7 of them were below the threshold. The scores overlap, so the threshold is low on purpose: it only stops questions that have little to do with the documents, and the later steps deal with the rest. The gate is skipped when Voyage's rate limit leaves no room to score every passage.

Answers are streamed as server-sent events. Closing the page or pressing Stop ends the request to the model and keeps what was written so far. The last three answered questions of a conversation are passed along, so follow-up questions work.

Each user can ask 10 questions a minute and 200 a day. When Voyage's rate limit is used up, a question is answered without reranking. If the search by meaning would have to wait more than 20 seconds for it, only the word search is used. On an account without a payment method, expect about one reranked question a minute. If the main Gemini model is overloaded or slow, `gemini-3.5-flash-lite` takes over. If both are overloaded, the chat says so, and DocuLens goes on trying for about 30 seconds before it gives up.

## The free AI quota

The free tier of Gemini allows a fixed number of requests a day for each model, shared by everyone who uses the same key. A new day starts at midnight in California. DocuLens is careful with them:

- When one model has no requests left, the other one takes over until the next day.
- When both are used up, the chat says so and when answers resume, and offers to try again. Documents that need Gemini wait with the status "Waiting for AI quota" and go on by themselves. A missing summary doesn't hold a document up.
- A question that was answered before gets the same answer without a new request, as long as the documents it was asked about still have the same versions. This works per user and across conversations. A follow-up that refers to what was said before is only reused after the same conversation.
- The settings show how many requests were made today. The counts contain nothing about who made them.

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

## Accounts

Passwords are hashed with argon2id. A session is a random token in an `HttpOnly`, `SameSite=Lax` cookie, and the database stores only its hash, so logging out ends the session on the server too. The API accepts changes only from the web app's own origin and limits sign-up and login attempts by address and by email.

## What can be uploaded

PDF, DOCX, TXT and Markdown files up to 20 MB and 500 pages are accepted. The API checks the content of a file, not only its name, and refuses damaged or password-protected PDFs, PDFs that take too long to open, and Word documents that unpack to more than 200 MB. Uploading a file again is detected, and a file with a known name can be added as a new version. The file and the job that processes it are saved in one transaction, so neither can exist without the other. Each user can store 50 documents and 200 MB.

## Operations

Logs are JSON lines with ids, timings and token counts, never questions, answers, file names or passages. A failed request to an AI service is logged with the reason. With `LOG_FILE` set, the log is also kept in files of 5 MB, and only the newest five stay. Each request gets an id, which is also in the `X-Request-Id` header of the response. On `SIGTERM`, the API stops accepting requests, gives answers 10 seconds and documents 15 seconds to finish, and closes its connections. Documents that aren't done by then are processed again after the restart.
