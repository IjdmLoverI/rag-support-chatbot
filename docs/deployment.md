# Deployment

The app is a standard Next.js server with a SQLite file and an optional local model cache, so it
wants a host with a persistent disk and a long-running Node process.

## Recommended: a small VM or a container platform with a volume

Render, Railway, Fly.io or any VPS:

1. Build the image from the `Dockerfile` and run it (port 3201). The embedding model is inside.
   Without Docker: Node 24, `npm ci`, `npm run build`, `npm run start`.
2. Mount a persistent volume at `/data`: the image keeps the database in `/data/app.sqlite`. Without
   Docker, set `DATABASE_PATH` and `MODEL_CACHE_DIR` to folders that survive a deploy.
3. Set `APP_URL` to the public URL, `SESSION_SECRET` to a random 32-byte hex string, real
   `ADMIN_EMAIL` / `ADMIN_PASSWORD`, `WIDGET_ALLOWED_ORIGINS` to the customer sites, and tell
   the rate limiter how to find the visitor's address (next section).
   A production server on a non-localhost `APP_URL` refuses to start with the example
   `SESSION_SECRET` or demo `ADMIN_PASSWORD` from `.env.example`, a missing or shorter than
   32-character secret, or an admin password shorter than 12 characters. If `APP_URL` still says
   localhost but the request came through another host name, the published values do not sign anyone
   in. That check reads the `Host`, `X-Forwarded-Host` and `Origin` headers, so it is a safety net
   against a forgotten setting, not a reason to keep the demo password.
   With `docker compose`, put the same settings in a `.env` file next to `docker-compose.yml`.
4. Without Docker, run `npm run model:download` during the build so the first start does not wait
   for the model.
5. Add `ANTHROPIC_API_KEY` to switch from demo mode to Claude. Add Slack / Telegram / email keys
   for live handoff notifications.

## Client addresses and rate limits

Route handlers never see the TCP socket, and `next start` passes a client's own
`X-Forwarded-For` through unchanged (it only fills the header when it is missing). So the app
believes the header only as far as your own proxies wrote it:

- `CLIENT_IP_HEADER`: the header your edge overwrites with the client address, for example
  `cf-connecting-ip` behind Cloudflare, `fly-client-ip` on Fly.io, or `x-real-ip` when nginx sets
  `proxy_set_header X-Real-IP $remote_addr`. Check your platform's documentation for the header
  it overwrites; a header the client can set itself is no better than `X-Forwarded-For`.
- `TRUST_PROXY_HOPS`: the number of proxies in front of the app that append to
  `X-Forwarded-For` (nginx with `$proxy_add_x_forwarded_for` is one). The entry that many places
  from the right is the address the outermost proxy saw; anything to its left came from the client.
- An IPv6 visitor counts by the first 64 bits of the address, which is what one connection gets.
- Neither set: the per-visitor limits apply to all visitors together, and the server logs a
  `rate_limit.shared_bucket` warning at start in production.

`CHAT_DAILY_LIMIT` and `HANDOFF_DAILY_LIMIT` cap all visitors together, and failed admin sign-ins
are capped at 300 per 15 minutes across all addresses, so neither model spend nor password guessing
depends on the per-visitor keys alone.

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
- Review `RATE_LIMIT_PER_MINUTE`, `CHAT_DAILY_LIMIT` and `MAX_MESSAGE_CHARS` for your traffic;
  the limiter is in-memory, so for several instances put it behind Redis with the same interface.
- Back up the SQLite file (it holds conversations and tickets) with `sqlite3 app.sqlite ".backup"`.
- Every passage a document contains can be opened by visitors through citation links. Do not upload
  internal files.
- Documents are parsed inside the server process. Oversized tables and `.docx` files are refused, and
  a document that stops the server twice is marked as failed instead of being tried at every start.
- Conversations contain what visitors typed. Logs are PII-redacted; set a retention policy for the
  database that matches your privacy notice.
