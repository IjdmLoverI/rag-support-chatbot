# RAG Support Chatbot

[![CI](https://github.com/IjdmLoverI/rag-support-chatbot/actions/workflows/ci.yml/badge.svg)](https://github.com/IjdmLoverI/rag-support-chatbot/actions/workflows/ci.yml)

A support chatbot for a company website: it answers customers from the company's own documents,
shows where each answer comes from, and passes the question to a person when the documents do not
cover it.

![A visitor asks about charging, gets an answer with a source, asks something the documents do not cover and leaves an email for a person](docs/screenshots/demo.gif)

> My own demo project, not client work. Kitebird is a fictional e-bike shop; I wrote its 22 help
> documents for this demo.

## Try it

You need Docker and nothing else: no API key, no Node, no account.

```bash
git clone https://github.com/IjdmLoverI/rag-support-chatbot.git
cd rag-support-chatbot
docker compose up
```

The first build takes a few minutes. When the log says `server.ready`, open:

| Address | What you see |
|---|---|
| <http://localhost:3311> | The demo shop with the chat bubble in the corner. Start here |
| <http://localhost:3310/admin> | The admin. Sign-in: `admin@kitebird.example` / `demo-admin-2026` (filled in for you) |

Three things to ask in the chat:

1. **"How long does a full charge take?"** The answer quotes the help centre. Click the number to
   open the exact passage.
2. **"Do you sell electric skateboards?"** It is not in the documents. The bot says so and offers a
   person. Leave an email, then find the ticket in **Admin > Handoff inbox**.
3. Upload a document of your own in **Admin > Documents** and ask about it.

`docker compose down -v` stops everything and deletes the data.

## What it does

- **Answers from your documents.** PDF, Word, Markdown, HTML, text files or a web address.
  Answers carry numbered links to the exact passages they use.
- **Says when it does not know.** The question goes to a person with the conversation attached: an
  inbox in the admin, plus Slack, Telegram or email.
- **Goes on any website with one script tag.** It works on phones, with the keyboard alone and in
  dark mode, and it loads only on the sites you allow.
- **Shows what customers ask.** Questions per day, ratings, most used documents, and the questions
  your documents do not answer yet.
- **Careful by default.** Documents are treated as data, not as orders: obvious attempts to instruct
  the bot are flagged and removed before it answers. Emails, phone and card numbers are masked in
  logs. Message and daily limits cap the model bill, and every model answer is logged with its tokens
  and response time.

| Handoff inbox | Analytics |
|---|---|
| ![A ticket with the visitor's email and the conversation](docs/screenshots/admin-inbox.png) | ![Questions per day, unanswered questions and top sources](docs/screenshots/admin-analytics.png) |

More screens: [documents](docs/screenshots/admin-documents.png),
[settings and embed code](docs/screenshots/admin-settings.png),
[phone](docs/screenshots/widget-mobile.png), [dark mode](docs/screenshots/admin-analytics-dark.png).

## Demo mode and real AI answers

Without a key the bot quotes the best sentences from the documents, and says so in the chat. With
an Anthropic or OpenAI key it writes a proper answer from the same passages, with the same sources:

```bash
ANTHROPIC_API_KEY=your-key docker compose up
```

Search runs on your own server in both cases, with a small model that is built into the image.

## How it works

```mermaid
flowchart LR
    D["Your documents"] --> I["Split and index"] --> DB[("SQLite")]
    W["Chat on your website"] --> S["Search: keywords + meaning"]
    DB --> S
    S -- "found" --> A["Answer with sources"] --> W
    S -- "not covered" --> P["Ticket for a person<br/>inbox, Slack, Telegram, email"]
```

The [architecture notes](docs/architecture.md) explain each step and why it is built this way.

**Built with** Next.js, React, TypeScript, SQLite, a local embedding model (all-MiniLM-L6-v2) and
the official Claude and OpenAI SDKs.

## Tested

- 317 unit and API tests, and 17 browser tests that include accessibility checks and the phone
  layout.
- Search quality is measured on 32 fixed questions: the right document is in the top 3 for all 26
  questions the documents cover, and first for 22 of them. Demo mode hands the other six to a person.
- Answers are measured on the same questions. With Claude, 25 or 26 of 26 contain the expected fact,
  depending on the model, and each cites the right document. Demo mode gets 18, because it quotes
  sentences instead of writing. [All models, times, costs and limits](docs/evaluation.md#answers).
- CI runs all of it on every pull request, then builds the Docker image, starts it and asks it
  questions.

## Limits

- Demo mode quotes sentences; it does not write. A question phrased very differently from the
  documents may go to a person although the answer is there.
- A follow-up such as "and on the Fold?" is recognised by simple rules, and the tests of search and
  answers have no follow-ups.
- One server and one SQLite file. That is enough for a help centre of a few thousand passages; for
  more there is a [Postgres plan](docs/postgres.md).
- One admin account, no roles.
- The help centre and the search model are in English. For another language, switch the embedding
  model and check the search quality on your own questions.

## More

[Settings and the script tag](docs/configuration.md) ·
[Deploy it](docs/deployment.md) ·
[Host a public demo](docs/demo-hosting.md) ·
[Development and tests](docs/development.md) ·
[Architecture](docs/architecture.md)

MIT licence.
