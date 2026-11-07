# Deployment

The app is a standard Next.js server with a SQLite file and an optional local model cache, so it
wants a host with a persistent disk and a long-running Node process.

## Recommended: a small VM or a container platform with a volume

Render, Railway, Fly.io or any VPS:

1. Node 24, `npm ci`, `npm run build`, `npm run start` (port 3201, or set `-p`).
2. Mount a persistent volume and point `DATABASE_PATH` (for example `/data/app.sqlite`) and
   `MODEL_CACHE_DIR` (for example `/data/models`) at it.
3. Set `APP_URL` to the public URL, `SESSION_SECRET` to a random 32-byte hex string, real
   `ADMIN_EMAIL` / `ADMIN_PASSWORD`, `WIDGET_ALLOWED_ORIGINS` to the customer sites, and
   `TRUST_PROXY=true` when a load balancer sets `X-Forwarded-For`.
   A production server on a non-localhost `APP_URL` refuses to start with the example
   `SESSION_SECRET` or demo `ADMIN_PASSWORD` from `.env.example`, a missing or shorter than
   32-character secret, or an admin password shorter than 12 characters.
4. Optional: `npm run model:download` once during the build so the first upload does not wait for
   the model download.
5. Add `ANTHROPIC_API_KEY` to switch from demo mode to Claude. Add Slack / Telegram / email keys
   for live handoff notifications.

## Vercel

Vercel functions have no persistent disk, so SQLite would reset on every cold start. To deploy
there, switch storage to Postgres + pgvector (see `postgres.md`), set
`EMBEDDINGS_PROVIDER=openai` (the ONNX runtime is heavy for serverless) and keep the rest as is.

## Hardening checklist

- Change the demo admin credentials and `SESSION_SECRET` (the server refuses the published ones).
- "Sign out" ends every admin session, including copies of the cookie. Changing `ADMIN_EMAIL`
  or `ADMIN_PASSWORD` and restarting does the same.
- Serve over HTTPS; the session cookie gets `Secure` automatically when `APP_URL` is https.
- Keep `URL_FETCH_ALLOW_PRIVATE=false`.
- Review `RATE_LIMIT_PER_MINUTE` and `MAX_MESSAGE_CHARS` for your traffic; the limiter is
  in-memory, so for several instances put it behind Redis with the same interface.
- Back up the SQLite file (it holds conversations and tickets) with `sqlite3 app.sqlite ".backup"`.
- Conversations contain what visitors typed. Logs are PII-redacted; set a retention policy for the
  database that matches your privacy notice.
