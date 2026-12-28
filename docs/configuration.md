# Configuration

## Put the widget on your site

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

If the widget does not appear, open the browser console: a page whose origin is not on the list gets
a `[support-assistant] not loaded` message with the address to add. A page opened from disk (`file://`) has
no origin and cannot be allowed; serve it over http.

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

## All settings

All settings are environment variables; `.env.example` lists them with defaults.

| Variable | Default | Purpose |
|---|---|---|
| `APP_URL` | `http://localhost:3201` | Public URL; used in citation links and notifications |
| `DATABASE_PATH` | `.data/app.sqlite` | SQLite file |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | demo values in `.env.example` | Admin sign-in |
| `SESSION_SECRET` | random per boot | Signs the admin cookie; set it so sessions survive restarts |
| `BOT_ID`, `BOT_NAME`, `COMPANY_NAME`, `BOT_GREETING`, `BOT_COLOR` | Kitebird values | First-boot bot defaults; later edited in the admin |
| `WIDGET_ALLOWED_ORIGINS` | `http://localhost:3211` | Global embed allowlist (comma-separated) |
| `DEMO_DATA` | `false` (`true` in `.env.example` and `docker-compose.yml`) | Fill an empty database with the sample help centre and two weeks of fictional conversations |
| `PUBLIC_DEMO`, `DEMO_RESET_HOURS` | `false`, `6` | A demo strangers can open: see [demo-hosting.md](demo-hosting.md) |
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
| `CLIENT_IP_HEADER` | none | A header your edge overwrites with the visitor's address (`cf-connecting-ip`, `fly-client-ip`); see [deployment.md](deployment.md) |
| `NOTIFY_CHANNELS` | `slack,telegram,email` | Handoff channels |
