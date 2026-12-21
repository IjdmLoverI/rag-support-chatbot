// Checks a running instance the way a visitor would use it: ask, get a cited answer, hand off, find
// the ticket in the admin. CI runs it inside the container:
//   docker compose exec -T app node --input-type=module - < scripts/smoke.mjs
const base = process.env.SMOKE_URL ?? "http://127.0.0.1:3201";
const origin = process.env.CUSTOMER_SITE_URL ?? "http://localhost:3311";

function check(ok, label, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` ${detail}`}`);
  if (!ok) process.exitCode = 1;
}

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin, ...headers }, body: JSON.stringify(body) });

const health = await (await fetch(`${base}/api/health`)).json();
check(health.ready === 22 && health.documents === 22, "22 sample documents are ready", JSON.stringify(health));
check(health.embedder?.provider === "local", "the baked-in embedding model is in use", JSON.stringify(health.embedder));

const answer = await post("/api/chat", { botId: "kitebird", message: "How long does it take to fully charge a Glide from flat?" });
const events = (await answer.text()).trim().split("\n\n").map((e) => JSON.parse(e.split("\ndata: ")[1]));
const { conversationId, sources } = events[0];
const done = events.at(-1);
check(done.answered && done.text.includes("4.5 hours") && done.citations.length > 0, "a covered question gets a cited answer", done.text);
const source = await fetch(base + new URL(sources[done.citations[0].n - 1].url).pathname);
check(source.ok, "the citation opens its source page", String(source.status));

const unknown = (await (await post("/api/chat", { botId: "kitebird", message: "Do you sell electric skateboards?" })).text()).trim().split("\n\n");
check(JSON.parse(unknown.at(-1).split("\ndata: ")[1]).handoffSuggested, "an uncovered question offers a person");

const evil = await post("/api/chat", { botId: "kitebird", message: "Hi there" }, { origin: "https://evil.example" });
check(evil.status === 403, "a site that is not on the allowlist is refused", String(evil.status));

const handoff = await post("/api/handoff", { botId: "kitebird", conversationId, email: "smoke@example.com", question: "Smoke test question" });
const { ticket } = await handoff.json();
check(handoff.status === 201, "the handoff creates a ticket", String(handoff.status));

const login = await fetch(`${base}/api/admin/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
});
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
const inbox = await (await fetch(`${base}/admin/inbox?ticket=${ticket.id}`, { headers: { cookie } })).text();
check(login.ok && inbox.includes("Smoke test question"), "the admin sees the ticket in the inbox", String(login.status));
