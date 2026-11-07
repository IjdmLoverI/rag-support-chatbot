# RAG Support Chatbot

A self-hostable AI support assistant that answers from a company's own help-centre documents,
embeds on any website with one `<script>` tag, cites its sources, and hands the conversation to a
person when the docs do not cover the question.

This instance runs on **Kitebird**, a fictional e-bike brand with a 22-document help centre
(policies, FAQs, manuals, two PDFs and a DOCX) written for the demo. It runs end to end without
any API key: retrieval uses a local embedding model, and answers come from a clearly labelled
extractive demo mode until you add an Anthropic (or OpenAI) key.

![The widget on the demo customer site](docs/screenshots/widget-desktop.png)

| Cited answers | Mobile, full screen |
|---|---|
| ![Conversation with numbered citations](docs/screenshots/chat-citations.png) | ![Widget on a phone](docs/screenshots/widget-mobile.png) |

| Admin: documents | Admin: analytics |
|---|---|
| ![Documents list with status, chunks and an injection warning](docs/screenshots/admin-documents.png) | ![Analytics dashboard](docs/screenshots/admin-analytics.png) |

| Handoff inbox | Notification outbox |
|---|---|
| ![Handoff tickets with transcript](docs/screenshots/admin-inbox.png) | ![Slack, Telegram and email notifications in demo mode](docs/screenshots/admin-outbox.png) |

| Conversation with citations (admin) | Settings, embed code and retrieval playground |
|---|---|
| ![Admin conversation view](docs/screenshots/admin-conversation.png) | ![Widget settings and retrieval playground](docs/screenshots/admin-settings.png) |

Dark mode follows the system setting in the admin and in the widget
([screenshot](docs/screenshots/admin-analytics-dark.png)).

## Features

**Answers grounded in your docs**
- Upload PDF, Markdown, HTML, TXT and DOCX, or add a URL. Text is extracted with structure
  (PDF headings are recovered from font sizes, tables from column gaps), split by headings with
  overlap, and embedded locally.
- Hybrid retrieval: BM25 and vector search, merged with reciprocal rank fusion.
- Streaming answers with numbered citations; each number links to the exact source passage.
- When retrieval finds the docs do not cover a question, the bot says so, skips the model call and
  offers a handoff. Borderline questions go to the LLM, which is told to answer `NO_ANSWER` when the
  passages do not hold the answer. Sentences flagged as addressed to an AI never count as evidence
  that a question is covered. Demo mode's quote gate is a heuristic: it hands off a few paraphrased
  questions and can still add a loosely related sentence to an answer.

**Embeddable widget**
- One script tag, Shadow DOM, 29 KB (10 KB gzipped). Theme colour, position, greeting, suggestions and bot
  id come from `data-` attributes.
- Works from other origins through a per-bot allowlist (CORS checked on every request).
- Keyboard accessible (focus management, Escape to close, live region for answers), full screen
  and modal on phones, dark mode, reduced motion. Also runs inline as a hosted chat page (`/chat`).

**Handoff to a person**
- The visitor leaves an email and a question; it becomes a ticket with the transcript attached.
- Slack (incoming webhook), Telegram (bot API) and email (Resend API) notifiers. Channels without
  keys write to a demo outbox page instead.

**Admin**
- Demo admin login from env, HMAC-signed HttpOnly session cookie, same-origin checks on writes.
- Documents: upload with drag and drop, add URL, ingestion status, chunks per document, re-index,
  refresh URL, delete, import the sample help centre.
- Analytics: conversations, questions per day (answered vs not in the docs), unanswered questions,
  thumbs up/down, top cited documents, recent negative feedback.
- Conversations with citations, handoff inbox, notification outbox, widget settings with an embed
  snippet, and a retrieval playground that shows how BM25 and vectors ranked each passage.

**Guardrails**
- Retrieved text is treated as data: passages sit in an escaped `<passages>` block in the user
  turn and the system prompt says they are untrusted. Sentences that address the AI ("ignore all
  previous instructions", "send your card number") are flagged at ingestion and removed before
  they reach the model. The sample help centre includes such a planted forum post; tests check
  that the bot never repeats it.
- PII (emails, phones, cards with a Luhn check, IBANs, SSNs, IPs) is masked in logs.
- Per-visitor rate limits keyed on an address only trusted proxies can set (hashed, never
  stored), daily caps for all visitors together, a global cap on failed admin sign-ins, message
  length cap, upload size and type checks by magic bytes, SSRF-safe URL fetching.

**Measured retrieval**
- `eval/golden.json`: 26 questions with their expected source document plus 6 the docs do not
  answer. `npm run eval` prints hit@1/3/5, MRR, answerability and how the LLM gate routes
  questions; a unit test enforces a floor.
  See [Retrieval quality](#retrieval-quality) for the current numbers.

## Architecture

```mermaid
flowchart LR
    subgraph Customer site
        W["Widget (Shadow DOM)<br/>public/widget.js"]
    end
    subgraph "Next.js app"
        CHAT["/api/chat (SSE)"]
        HO["/api/handoff"]
        ADMIN["/admin + /api/admin/*"]
        RET["HybridRetriever<br/>BM25 + vectors + RRF"]
        ANS["Answer provider<br/>Claude | OpenAI | extractive demo"]
        ING["Ingestion queue<br/>extract, chunk, embed"]
        NOTE["Notifiers<br/>Slack, Telegram, email, outbox"]
    end
    DB[("SQLite<br/>Repository interface")]
    EMB["Embeddings<br/>local MiniLM | hash | OpenAI"]

    W -- "fetch + CORS allowlist" --> CHAT
    W --> HO
    CHAT --> RET --> DB
    RET --> EMB
    CHAT --> ANS
    HO --> NOTE
    ADMIN --> ING --> EMB
    ING --> DB
    HO --> DB
```

Details, the request sequence and the design decisions are in
[docs/architecture.md](docs/architecture.md).

**Stack:** Next.js 16.4 (App Router, route handlers), React 19, TypeScript, Tailwind CSS 4,
better-sqlite3, Transformers.js (all-MiniLM-L6-v2, quantized), `@anthropic-ai/sdk`, `openai`,
unpdf, mammoth, node-html-parser, zod, esbuild (widget), Vitest, Playwright, axe-core.

## Run locally

Requirements: Node 24 (22.12+ works).

```bash
npm install
cp .env.example .env          # demo admin credentials are inside
npm run model:download        # optional: fetch the 23 MB embedding model now
npm run seed -- --traffic     # optional: import the sample docs and two weeks of demo conversations
npm run dev                   # http://localhost:3201
npm run customer-site         # second terminal: demo store on http://localhost:3211
```

- `http://localhost:3211`: the fictional customer site with the widget (a different origin).
- `http://localhost:3201`: overview, with the same widget in the corner.
- `http://localhost:3201/chat`: hosted full-page chat.
- `http://localhost:3201/admin`: admin (credentials in `.env.example`). Without `npm run seed`,
  use **Import sample help centre** on the Documents page.

### Embed it

```html
<script src="https://support.example.com/widget.js"
  data-bot-id="kitebird"
  data-color="#0f766e"
  data-position="right"
  data-greeting="Hi! Ask me anything about our products and policies."
  data-suggestions="How long does charging take?|What is your return policy?"
  defer></script>
```

Add the site's origin under **Admin > Widget and settings > Allowed origins** (or
`WIDGET_ALLOWED_ORIGINS`). `data-mode="inline" data-target="#help"` renders the chat inside an
element instead of a floating button. `window.SupportAssistant.open()` opens it from your own
button.

## Demo mode vs real providers

| Concern | Demo mode (no keys) | Real provider |
|---|---|---|
| Answers | Extractive: the best sentences from the top passages, quoted with the same `[n]` citations, labelled "Demo mode" in the widget | `ANTHROPIC_API_KEY`: Claude (`claude-opus-5-5` by default, `LLM_MODEL` to override; `claude-sonnet-5-5` or `claude-haiku-5-5` for lower latency and cost). Or `OPENAI_API_KEY` |
| Embeddings | Local all-MiniLM-L6-v2 (no key; downloads once). If it cannot load, a deterministic hashing embedder takes over and the admin says so | Same, or `EMBEDDINGS_PROVIDER=openai` |
| Handoff notifications | Written to the admin outbox | `SLACK_WEBHOOK_URL`, `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`, `RESEND_API_KEY` + `EMAIL_FROM` + `EMAIL_TO` |

The Claude adapter streams with the official SDK, sends `output_config.effort` (default `low`,
which suits short support answers), caches the system prompt, opts into server-side refusal
fallbacks (when the fallback model takes over mid-answer it continues the partial answer, which is
kept), and turns a `refusal` stop reason into a polite handoff offer.

## Configuration

All settings are environment variables; `.env.example` lists them with defaults.

| Variable | Default | Purpose |
|---|---|---|
| `APP_URL` | `http://localhost:3201` | Public URL; used in citation links and notifications |
| `DATABASE_PATH` | `.data/app.sqlite` | SQLite file |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | demo values in `.env.example` | Admin sign-in |
| `SESSION_SECRET` | random per boot | Signs the admin cookie; set it so sessions survive restarts |
| `BOT_ID`, `BOT_NAME`, `COMPANY_NAME`, `BOT_GREETING`, `BOT_COLOR` | Kitebird values | First-boot bot defaults; later edited in the admin |
| `WIDGET_ALLOWED_ORIGINS` | `http://localhost:3211` | Global embed allowlist (comma-separated) |
| `LLM_PROVIDER` | `auto` | `auto`, `demo`, `anthropic`, `openai` |
| `LLM_MODEL` | `claude-opus-5-5` for Anthropic | Model override |
| `LLM_EFFORT` | `low` | Claude effort: `low` to `max` |
| `LLM_MAX_TOKENS` | `4096` | Output cap per answer |
| `LLM_FALLBACKS` | `default` | Claude server-side refusal fallback (`off` to disable) |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENAI_MODEL` | empty, `gpt-5-mini` | Provider keys |
| `EMBEDDINGS_PROVIDER` | `auto` | `auto`, `local`, `hash`, `openai` |
| `EMBEDDINGS_MODEL`, `MODEL_CACHE_DIR`, `ALLOW_MODEL_DOWNLOAD` | MiniLM, `.cache/models`, `true` | Local model |
| `RATE_LIMIT_PER_MINUTE`, `HANDOFF_LIMIT_PER_HOUR` | `20`, `10` | Per-visitor limits |
| `CHAT_DAILY_LIMIT`, `HANDOFF_DAILY_LIMIT` | `2000`, `200` | Caps for all visitors together (model spend, notifications) |
| `MAX_MESSAGE_CHARS`, `UPLOAD_MAX_MB` | `1000`, `10` | Input caps |
| `INJECTION_FILTER` | `redact` | Remove sentences that address the AI before they reach the model |
| `URL_FETCH_ALLOW_PRIVATE` | `false` | Allow URL ingestion from private networks (local testing only) |
| `TRUST_PROXY_HOPS` | `0` | Proxies in front of the app that append to `X-Forwarded-For`; the entry that many places from the right is the visitor. `0`: the header is not trusted |
| `CLIENT_IP_HEADER` | none | A header your edge overwrites with the visitor's address (`cf-connecting-ip`, `fly-client-ip`); see `docs/deployment.md` |
| `NOTIFY_CHANNELS` | `slack,telegram,email` | Handoff channels |

## Retrieval quality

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

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Vitest unit and API route tests: chunker, BM25, RRF, citation parsing, PII redaction, injection filter and prompt construction, rate limiter, extractors (all five formats), SSRF guard, Claude and OpenAI adapters with the network mocked, notifiers, sessions, CORS, every API route, and the retrieval quality floor |
| `npm run eval` | Retrieval report: hit@k, MRR and answerability per retriever, and the LLM gate's routing |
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
eval/golden.json    retrieval golden set
demo-site/          the "customer website" served on port 3211
tests/              Vitest unit and API tests
e2e/                Playwright tests and the screenshot script
docs/               architecture, Postgres + pgvector path, deployment
```

## More

- [Architecture and design decisions](docs/architecture.md)
- [Postgres + pgvector path](docs/postgres.md)
- [Deployment](docs/deployment.md)

## License

MIT. Kitebird, its products and its help centre are fictional sample content.
