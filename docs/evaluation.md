# Evaluation

How well does it find the right passage, and does the answer say the right thing? Both are measured
on the same 32 questions about the 22-document sample help centre (`eval/golden.json`): 26 that the
documents cover, 6 that they do not. CI runs both and fails when a number drops below today's
(`src/lib/eval/floors.ts`).

```bash
npm run eval                  # search
npm run eval -- --answers     # answers
```

**Read the numbers with care.** The confidence thresholds were tuned on these same 32 questions, so
the results for "answer or hand over" are optimistic, and there is no held-out set yet. With 26
questions one question is 4 points: hybrid search beats vectors alone on hit@1 by a single one.

## Search

| Embedder | Retriever | hit@1 | hit@3 | hit@5 | MRR@10 |
|---|---|---|---|---|---|
| local all-MiniLM-L6-v2 (default) | BM25 only | 17 of 26 (65%) | 25 (96%) | 26 (100%) | 0.815 |
| | vectors only | 21 of 26 (81%) | 26 (100%) | 26 (100%) | 0.904 |
| | **hybrid (RRF)** | **22 of 26 (85%)** | **26 (100%)** | **26 (100%)** | **0.923** |
| hashing fallback (used in the tests) | vectors only | 20 of 26 (77%) | 25 (96%) | 25 (96%) | 0.857 |
| | **hybrid (RRF)** | **21 of 26 (81%)** | **25 (96%)** | **26 (100%)** | **0.892** |

A hit means a passage from the right document, not necessarily the passage with the fact. The next
section measures that.

The answerability gate (hand over instead of answering) is right on 29 of 32 questions with the
local model and 28 of 32 with the hashing embedder; with the local model it never answered a
question the documents do not cover. The misses are paraphrases with little word overlap ("set me
back" for price). A real model sits behind a looser gate and decides for itself: that gate keeps all
26 covered questions and hands over 2 of the 6 uncovered ones without a model call (1 of 6 with the
hashing embedder). The model is told to decline the rest with `NO_ANSWER`.

## Answers

Each question goes through the same code as a visitor's message, in a conversation of its own.
The checks are plain text comparisons, so the same answer always gets the same score and no second
model has to judge it:

- **Fact in the passages:** one of the five passages the answer is written from contains the fact,
  for example "4.5 hours". This separates search misses from answer misses.
- **Fact in the answer:** the answer contains it, in one of a few accepted wordings.
- **Right source:** the answer cites a document that covers the question.
- **Declined:** a question the documents do not cover gets no answer.

Demo mode, which quotes sentences and uses no language model:

| | local model (default) | hashing fallback |
|---|---|---|
| Fact in the passages | 26 of 26 | 23 of 26 |
| Answered | 23 of 26 | 23 of 26 |
| **Fact in the answer** | **18 of 26** | **10 of 26** |
| Right source cited | 22 of 26 | 20 of 26 |
| Uncovered questions declined | 6 of 6 | 5 of 6 |

What limits it: with the local model the fact is always among the five passages, so search is not
the problem. The demo answerer is. It picks sentences that share words with the question, so asked
how long an update takes, it quotes sentences about updates and misses "about 8 minutes". It also
hands over three covered questions because of the strict gate. It was not tuned to raise these
numbers.

### With a real model

```bash
ANTHROPIC_API_KEY=your-key npm run eval -- --answers --provider anthropic
```

The same questions and checks, plus tokens (cached ones apart), time to first token and total time,
p50 and p95. `--provider openai` and `LLM_MODEL` select another model, so models can be compared on
one set. It sends up to 32 paid requests and never runs in CI. **I have not run it yet, so there are
no numbers for a real model here.**

### What it does not measure

- Extra claims next to the right fact, tone, and whether the answer is pleasant to read.
- The checks are strict. A right answer in words the list does not have counts as wrong ("Child seat:
  Glide yes, Trail no, Fold no", q11 with the hashing fallback), and so does a right price quoted
  from a document that is not on the question's list (q22).
- Follow-up questions: every question stands alone.
