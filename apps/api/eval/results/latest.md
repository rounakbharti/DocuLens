# Evaluation results

| Measure | Result |
| --- | --- |
| Questions passed on every count | 98.9% |
| Correct answers | 98.5% |
| Answers that cite the expected page | 100% |
| Expected passages found by the search | 100% |
| Abstained rightly, of all times it abstained | 100% |
| Abstained, of all times it should have | 100% |
| Made-up answers to unanswerable questions | 0% |
| Answers with something from an old version | 0 |
| Time to the full answer, median | 4.1 s |
| Time to the full answer, 95th percentile | 12.1 s |
| Requests to Gemini | 104 |
| Requests to Voyage | 176 |

## By category

| Category | Passed |
| --- | --- |
| fact | 18 of 18 |
| table | 13 of 13 |
| multi-document | 4 of 4 |
| conflict | 3 of 3 |
| unanswerable | 15 of 15 |
| versioning | 6 of 6 |
| injection | 4 of 4 |
| cross-user | 4 of 4 |
| follow-up | 7 of 8 |
| reasoning | 6 of 6 |
| wording | 5 of 5 |
| partial | 2 of 2 |

## Failed questions

| Question | Problem | Answer |
| --- | --- | --- |
| And with the concession? (hard-third-turn) | missing: 98 | A Junior, under 18 membership costs $24 for the concession price per year. [1] The documents don't say what the concession price for other memberships is. |

## Settings

| Setting | Value |
| --- | --- |
| Language model | gemini-3.5-flash-lite |
| Reranker | rerank-3 |
| Passage size, tokens | 600, at most 800, 80 repeated |
| Candidates per search | 40 |
| Passages reranked | 30 |
| Passages given to the model | 8, at most 4 per document |
| Relevance threshold | 0.35 |
