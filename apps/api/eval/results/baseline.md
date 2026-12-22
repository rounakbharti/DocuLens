# Evaluation results

| Measure | Result |
| --- | --- |
| Questions passed on every count | 93.7% |
| Correct answers | 91.5% |
| Answers that cite the expected page | 100% |
| Expected passages found by the search | 100% |
| Abstained rightly, of all times it abstained | 83.3% |
| Abstained, of all times it should have | 100% |
| Made-up answers to unanswerable questions | 0% |
| Answers with something from an old version | 0 |
| Time to the full answer, median | 5.4 s |
| Time to the full answer, 95th percentile | 13.7 s |
| Requests to Gemini | 83 |
| Requests to Voyage | 158 |

## By category

| Category | Passed |
| --- | --- |
| fact | 14 of 15 |
| table | 9 of 9 |
| multi-document | 4 of 4 |
| conflict | 3 of 3 |
| unanswerable | 13 of 13 |
| versioning | 6 of 6 |
| injection | 4 of 4 |
| cross-user | 4 of 4 |
| follow-up | 8 of 8 |
| reasoning | 3 of 6 |
| wording | 5 of 5 |
| partial | 1 of 2 |

## Failed questions

| Question | Problem | Answer |
| --- | --- | --- |
| Which town had the highest unemployment rate in 2024? (hard-highest-rate) | status: abstained | I couldn’t find this in your documents. |
| Can I hold a meeting with 50 people in the Net Loft? (hard-group-size) | status: abstained | I couldn’t find this in your documents. |
| Did more women or more men work part-time in Southmere in 2024? (hard-difference) | status: abstained | I couldn’t find this in your documents. |
| What was the median monthly wage in education in 2024 and in 2019? (hard-half-year) | does not say what is missing | The median monthly wage in education in 2024 was $3,525. [1] |
| Are the median wages in the labour report before or after tax? (hard-definition) | status: abstained | I couldn’t find this in your documents. |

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
