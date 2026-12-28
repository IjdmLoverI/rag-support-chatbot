# Development

## Run without Docker

Node 24 (22.12 or newer works).

```bash
npm install
cp .env.example .env     # demo admin sign-in and DEMO_DATA=true are inside
npm run dev              # http://localhost:3201
npm run customer-site    # second terminal: demo store on http://localhost:3211
```

The first start downloads the 23 MB embedding model into `.cache/models`, indexes the 22 sample
documents and replays two weeks of fictional conversations. Without a network it falls back to a
simpler built-in embedder and says so in the admin.

- `/`: overview with the widget in the corner
- `/chat`: full-page chat you can link to
- `/admin`: documents, analytics, conversations, inbox, outbox, settings

Set `DEMO_DATA=false` and use a new `DATABASE_PATH` to start with your own documents.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Vitest unit and API route tests: chunker, BM25, RRF, citation parsing, PII redaction, injection filter and prompt construction, rate limiter, extractors (all five formats), SSRF guard, Claude and OpenAI adapters with the network mocked, notifiers, sessions, CORS, every API route, and the floors for search and demo-mode answers |
| `npm run eval` | Search report: hit@k, MRR and answerability per retriever, and the LLM gate's routing. Exits with 1 below the floor |
| `npm run eval -- --answers` | Answer report for demo mode: is the fact in the answer, is the right document cited, are uncovered questions declined. `--provider anthropic` or `openai` asks a real model instead (paid, needs a key). See [evaluation.md](evaluation.md) |
| `npm run e2e` | Playwright: upload the sample docs in the admin, ask in the widget on the second-origin site, open a citation, give feedback, hand off, find the ticket in the inbox and the outbox; keyboard-only use; allowlist enforcement; phone layout; axe on the customer site, widget, hosted chat and every admin page |
| `npm run lint`, `npm run typecheck` | ESLint (Next config) and `tsc --noEmit` |
| `npm run screenshots` | Regenerates `docs/screenshots` against a seeded database |

Set `PW_CHANNEL=chrome` to run Playwright with an installed Chrome instead of the bundled
Chromium.

## Project layout

```
src/app/            Next.js routes: API, hosted chat, source viewer, admin
src/lib/            ingestion, search, llm, chat, handoff, guardrails, storage
src/widget/         embeddable widget (bundled to public/widget.js)
samples/            fictional Kitebird help centre (+ Markdown sources of the PDFs/DOCX)
eval/golden.json    questions with the expected document and facts
demo-site/          the "customer website" served on port 3211
tests/              Vitest unit and API tests
e2e/                Playwright tests and the screenshot script
docs/               architecture, Postgres + pgvector path, deployment
```
