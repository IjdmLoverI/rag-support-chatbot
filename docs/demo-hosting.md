# Hosting a public demo

`PUBLIC_DEMO=true` makes one instance safe to hand to strangers:

- **No bill.** Model, Slack, Telegram and email keys are ignored, even if they are set. Answers are
  quoted from the documents; embeddings run on the local model inside the image.
- **Nothing to break.** Everyone can sign in to the admin and look around, but every change is
  refused. One visitor cannot sign the others out or lock the sign-in page.
- **Little personal data kept.** Emails and names left in the handoff form are masked, and emails,
  phone and card numbers in messages are cut out, before anything is stored. Names and postal
  addresses typed into a message are not recognised. All visitor data is deleted every
  `DEMO_RESET_HOURS` (default 6) and at every start; the fictional conversations come back with fresh
  dates.
- **Visitors do not see each other.** The admin shows "Hidden on the public demo" in place of
  whatever visitors typed. Only the fictional conversations are readable.
- **Limits.** 20 messages a minute and 10 handoffs an hour per visitor, 2,000 messages and 200
  handoffs a day in total, 1,000 characters per message. The search
  playground in the admin has the 20 a minute limit too. No uploads.

## What to run

Two containers from one image: the assistant (port 3201) and the demo store (port 3211), each on its
own https address.

```bash
docker build -t rag-support-chatbot .

docker run -d --init --restart unless-stopped --name assistant -p 127.0.0.1:3201:3201 --memory 1g \
  -e APP_URL=https://assistant.example.com \
  -e CUSTOMER_SITE_URL=https://store.example.com \
  -e WIDGET_ALLOWED_ORIGINS=https://store.example.com \
  -e PUBLIC_DEMO=true \
  -e ADMIN_EMAIL=admin@kitebird.example -e ADMIN_PASSWORD=demo-admin-2026 \
  -e CLIENT_IP_HEADER=cf-connecting-ip \
  rag-support-chatbot

docker run -d --init --restart unless-stopped --name store -p 127.0.0.1:3211:3211 --memory 128m \
  --no-healthcheck \
  -e APP_URL=https://assistant.example.com \
  rag-support-chatbot node scripts/customer-site.mjs
```

Put a reverse proxy or a tunnel with HTTPS in front of both ports.

| Setting | Why |
|---|---|
| `APP_URL` | Must be the exact public address. Citation links and the sign-in cookie depend on it |
| `WIDGET_ALLOWED_ORIGINS` | The store's address; the widget refuses to load anywhere else |
| `PUBLIC_DEMO=true` | Everything in the list above |
| `CLIENT_IP_HEADER` or `TRUST_PROXY_HOPS` | How your proxy passes on the visitor's address ([details](deployment.md#client-addresses-and-rate-limits)). Without it all visitors share the 20 messages a minute |

No secret is needed: the session key is generated at start. No volume is needed either: the data
starts fresh every time.

**Memory:** the assistant used about 225 MB when idle, 236 MB after 32 questions and 272 MB at its
peak, which includes indexing the documents at start. The store used about 15 MB. Measured with
`docker stats` and the container's own peak counter on a GitHub Actions runner, with the commands
above. Smaller limits than the ones above were not tested. The image is 532 MB.

**Health check:** `GET /api/health` answers 200 with the number of indexed documents. The image
already has a Docker health check on it; the store has no such page, so the check is off there.
