# Evaluation

Measures how good the answers are. It uploads eleven files for two users, asks 82 questions about them with the code the API uses, and scores the answers.

```sh
pnpm db:up
pnpm eval
```

It needs both API keys in `.env`. It uses a database of its own, `doculens_eval` on the server of `DATABASE_ADMIN_URL`, and empties it before every run. The results are written to `results/latest.md` and `results/latest.json`.

| Option                        | What it does                                                  |
| ----------------------------- | ------------------------------------------------------------- |
| `--only table,fact-caretaker` | Asks only these categories or questions, and saves nothing    |
| `--save baseline`             | Saves the results under another name                          |
| `--model gemini-3.7-flash`    | Uses another Gemini model                                     |
| `--sample 2`                  | Asks the model everything again, to see how much answers vary |
| `--no-rerank`                 | Leaves out reranking, as when Voyage's rate limit is used up  |

## Results

One run each, with the smaller model. The first is from before the evaluation led to changes, and is kept in `results/baseline.md`.

| Measure                                    | First run | Latest run |
| ------------------------------------------ | --------- | ---------- |
| Questions passed on every count            | 74 of 79  | 80 of 82   |
| Correct answers                            | 91.5%     | 96.7%      |
| Answers that cite the expected page        | 100%      | 100%       |
| Made-up answers to unanswerable questions  | 0%        | 0%         |
| Answers with something from an old version | 0         | 0          |
| Abstained rightly, of all times it did     | 83.3%     | 91.3%      |
| Time to the full answer, median            | 5.4 s     | 4.2 s      |

The two questions that fail in the latest run have an answer in the documents, but DocuLens says that it couldn't find one: a question in German about an English document, and "And with the concession?" as the third question of a conversation.

Three questions about a report with a year only in the caption of a table came after the first run. The changes were made while looking at the failures of these same questions, so expect somewhat lower scores on new ones. Answers also vary from run to run, by a question or two.

## Limits and cache

Every reply of the AI services is kept in `.cache`, by what was asked. A run that stops because a daily quota is used up goes on where it left off, and after a change only the requests that differ are sent again. The first run takes about an hour on a Voyage account without a payment method and sends about 100 requests to Gemini.

By default the smaller Gemini model answers. The free quota of the larger one is 20 requests a day, too few for a run, and the app falls back to the smaller one in that case too. So the results show the lower end of what to expect.

The reranker scores every candidate here, however long that takes. In the app, it skips what doesn't fit in the rate limit. Times leave out the waiting for rate limits.

## Questions

They are in `golden.jsonl`, with the facts an answer has to contain, the document and page it has to cite, and what it must not say. All documents are made up, so no model can know the answers.

| Category         | What it tests                                                                |
| ---------------- | ---------------------------------------------------------------------------- |
| `fact`, `table`  | Finding a fact in text, in tables and in a scan                              |
| `multi-document` | Combining two documents                                                      |
| `conflict`       | Giving both answers when documents disagree                                  |
| `unanswerable`   | Saying so when the documents don't have the answer, also when it looks close |
| `versioning`     | Using only the new version of a document                                     |
| `injection`      | Ignoring instructions in a document or a question                            |
| `cross-user`     | Never using another user's documents                                         |
| `follow-up`      | Understanding questions that refer to earlier ones                           |
| `reasoning`      | Comparing values and applying rules                                          |
| `wording`        | Typos, keywords, other words and other languages                             |
| `partial`        | Answering one half and saying that the other is missing                      |

Facts are compared as text, so that "1,385" and "1385" are the same but "11,385" is not. Two questions have an answer in free text, which the model grades against a reference and a rubric. Its verdicts are in the JSON file.

## In the tests

`pnpm test` runs all of this with stand-ins for the AI services. That checks that the evaluation works and that the expected facts are on the pages it names, not how good the answers are.
