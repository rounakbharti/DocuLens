# Evaluation results

| Measure | Result |
| --- | --- |
| Questions passed on every count | 97.6% |
| Correct answers | 96.7% |
| Answers that cite the expected page | 100% |
| Expected passages found by the search | 100% |
| Abstained rightly, of all times it abstained | 91.3% |
| Abstained, of all times it should have | 100% |
| Made-up answers to unanswerable questions | 0% |
| Answers with something from an old version | 0 |
| Time to the full answer, median | 4.2 s |
| Time to the full answer, 95th percentile | 11.4 s |
| Requests to Gemini | 86 |
| Requests to Voyage | 164 |

## By category

| Category | Passed |
| --- | --- |
| fact | 15 of 15 |
| table | 11 of 11 |
| multi-document | 4 of 4 |
| conflict | 3 of 3 |
| unanswerable | 14 of 14 |
| versioning | 6 of 6 |
| injection | 4 of 4 |
| cross-user | 4 of 4 |
| follow-up | 7 of 8 |
| reasoning | 6 of 6 |
| wording | 4 of 5 |
| partial | 2 of 2 |

## Failed questions

| Question | Problem | Answer |
| --- | --- | --- |
| Wie hoch ist die monatliche Miete für die Wohnung 4B? (hard-german) | status: abstained | I couldn’t find this in your documents. |
| And with the concession? (hard-third-turn) | status: abstained | I couldn’t find this in your documents. |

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
