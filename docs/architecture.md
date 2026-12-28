# Architecture

## Request flow

```mermaid
sequenceDiagram
    participant V as Visitor (customer site)
    participant W as Widget (Shadow DOM)
    participant API as /api/chat
    participant R as HybridRetriever
    participant L as Answer provider
    participant DB as SQLite

    V->>W: types a question
    W->>API: POST {botId, conversationId, message} (CORS allowlist)
    API->>API: rate limit per IP hash, length cap, daily cap
    API->>DB: store user message
    API->>R: search(question + context)
    R->>R: BM25 top 20 + vector top 20, reciprocal rank fusion
    R-->>API: top 5 passages + confidence (coverage, top cosine)
    alt docs do not cover it
        API-->>W: "not in the help centre" + handoff suggestion (no LLM call)
    else
        API->>L: system prompt + <passages> as untrusted data + question
        L-->>API: streamed text with [n] markers (or NO_ANSWER:), then token usage
        API-->>W: SSE meta / delta / done (validated citations)
    end
    API->>DB: store answer, citations, latency
    API->>API: log line with model, tokens, stop reason, time to first token
    W->>V: answer with numbered links to /sources/{chunkId}
```

## Modules

| Path | Responsibility |
|---|---|
| `src/lib/ingest/extract/*` | PDF (font-size aware, via unpdf), DOCX (mammoth), HTML (main content only), Markdown, TXT to heading-structured Markdown |
| `src/lib/ingest/chunker.ts` | Heading-aware chunking: sections by heading path, windows of ~180 words with ~36 words of overlap, tables split with their header row |
| `src/lib/ingest/service.ts` | Upload/URL intake, dedupe by SHA-256, background queue, embedding in batches, injection flags |
| `src/lib/ingest/fetch-url.ts` | URL ingestion with SSRF protection: addresses parsed and checked against a block list (IPv4-mapped, NAT64 and 6to4 forms included), the socket pinned to the checked addresses so DNS rebinding cannot swap them, every redirect re-checked, size and type caps |
| `src/lib/embeddings/*` | Local MiniLM via Transformers.js, deterministic hashing fallback, optional OpenAI |
| `src/lib/search/*` | Tokenizer + light stemmer, BM25, cosine top-k, RRF, the hybrid retriever and its answerability check |
| `src/lib/llm/*` | Prompt builder, Claude and OpenAI streaming adapters, extractive demo answerer, citation parser |
| `src/lib/chat/service.ts` | One chat turn end to end, as a stream of typed events |
| `src/lib/guard/*` | PII redaction for logs, prompt-injection heuristics, rate limiter, JSON logger |
| `src/lib/handoff/*` | Tickets and the Slack / Telegram / email notifiers, with a demo outbox |
| `src/lib/startup.ts`, `src/lib/demo/*` | What runs once at start: resume half-indexed documents, load the model, fill or reset the demo data |
| `src/lib/db/*` | `Repository` interface and the SQLite implementation (better-sqlite3) |
| `src/widget/*` | The embeddable widget, bundled by esbuild into `public/widget.js` |
| `src/app/*` | Next.js App Router: API routes, hosted chat, source viewer, admin |

## Design decisions

- **Hybrid retrieval with RRF.** Support questions mix exact tokens ("E04", "KB-OS 3.2", "$129")
  with paraphrases ("help me push it up a ramp" for walk assist). BM25 catches the first,
  embeddings the second. RRF merges ranks without calibrating BM25 scores against cosine
  similarities. `npm run eval` shows the effect per retriever.
- **Answerability before generation.** The retriever reports IDF-weighted query coverage and the
  best cosine similarity. When both are low the bot skips the LLM call, says it could not find the
  answer and offers a handoff. This saves tokens on off-topic questions and makes the "I don't
  know" path deterministic. The model can still decline with `NO_ANSWER:` when passages are
  related but do not contain the answer.
- **Only a finished answer is an answer.** The adapters report the stop reason and tokens and raise
  an error when a reply was refused, cut off or stalled. An empty reply and a `NO_ANSWER` anywhere in
  the text count as declined, so analytics do not show a gap as answered.
- **Citations are validated server-side.** The model cites `[n]` against numbered passages; the
  server drops markers that point at passages it never received before saving or sending the
  final text.
- **Retrieved text is data.** Passages go in the user turn inside `<passages>`, HTML-escaped so a
  document cannot close the tag; the system prompt (which never contains document text) says to
  treat them as untrusted. As a second layer, sentences that address the model ("ignore previous
  instructions", "send your card number") are flagged at ingestion, shown in the admin, and
  removed before they reach the model or the extractive answer. Titles and headings are checked too,
  and an order spread over several lines loses all of them. These are patterns for the obvious cases;
  a reworded order gets through to the first layer.
- **Demo mode is a real code path.** Without keys the extractive provider quotes the best
  sentences from the same passages with the same `[n]` format, so the widget, citations,
  analytics and tests behave exactly as with an LLM.
- **SQLite behind an interface.** One file, WAL mode, no server to run. `docs/postgres.md`
  describes the pgvector path.
- **Widget isolation.** Shadow DOM keeps host-page CSS out and widget CSS in. Rendering uses DOM
  APIs only (no `innerHTML` for model or document text). The API is called with
  `credentials: "omit"`; the allowlist is checked per bot on every request.

## Data model

```mermaid
erDiagram
    documents ||--o{ chunks : "split into"
    documents ||--|| document_blobs : "original file"
    bots ||--o{ conversations : has
    conversations ||--o{ messages : contains
    conversations ||--o{ tickets : "handed off as"
    tickets ||--o{ outbox : notifies
```
