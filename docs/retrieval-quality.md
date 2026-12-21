# Retrieval quality

`npm run eval` on the 22-document sample help centre (26 answerable questions, 6 unanswerable):

| Embedder | Retriever | hit@1 | hit@3 | hit@5 | MRR@10 |
|---|---|---|---|---|---|
| local all-MiniLM-L6-v2 (default) | BM25 only | 65.4% | 96.2% | 100% | 0.815 |
| | vectors only | 80.8% | 100% | 100% | 0.904 |
| | **hybrid (RRF)** | **84.6%** | **100%** | **100%** | **0.923** |
| hashing fallback (CI) | vectors only | 76.9% | 96.2% | 96.2% | 0.857 |
| | **hybrid (RRF)** | **80.8%** | **96.2%** | **100%** | **0.892** |

The answerability gate (hand off instead of answering) is right on 29 of 32 questions with the
local model and 28 of 32 with the hashing embedder; it never answered an unanswerable question
with the local model. The misses are paraphrases with little word overlap ("set me back" for
price), where a real LLM behind the looser gate still gets the passages and decides. That looser
gate keeps all 26 covered questions and, with the hashing embedder, hands 1 of the 6 uncovered
ones off without a model call; the model declines the rest with `NO_ANSWER`.
`tests/unit/retrieval-eval.test.ts` fails the build if the hashing-embedder numbers drop below
hit@3 92%, hit@5 96%, MRR 0.85 or answerability 84%, if hybrid MRR falls below the better single
retriever, or if the LLM gate drops a covered question or hands off fewer uncovered ones.
