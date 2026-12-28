import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PATCH as saveBot } from "@/app/api/admin/bot/route";
import { GET as listDocuments, POST as upload } from "@/app/api/admin/documents/route";
import { POST as login } from "@/app/api/admin/login/route";
import { POST as logout } from "@/app/api/admin/logout/route";
import { POST as chat } from "@/app/api/chat/route";
import { POST as handoff } from "@/app/api/handoff/route";
import { EXAMPLE_ADMIN_PASSWORD, loadConfig } from "@/lib/config";
import { setContainerForTests, type Container } from "@/lib/container";
import { ensureDemoData, resetDemoData } from "@/lib/demo/demo-data";
import { hideVisitorText, HIDDEN_TEXT } from "@/lib/demo/privacy";
import { createEmbedderProvider } from "@/lib/embeddings";
import { SAMPLES, testContainer, withSamples } from "../support/container";
import { adminCookie, adminRequest, APP, CUSTOMER, post, readEvents } from "./helpers";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  container = undefined;
  setContainerForTests(undefined);
});

const publicDemo = () => (container = testContainer({ env: { PUBLIC_DEMO: "true", ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD } }));
const cookie = () => adminCookie({ password: EXAMPLE_ADMIN_PASSWORD });

describe("public demo", () => {
  it("lets a visitor look at the admin but refuses every change", async () => {
    const c = publicDemo();
    await withSamples(c, ["faq.md"]);
    expect((await listDocuments(adminRequest("/api/admin/documents", {}, cookie()))).status).toBe(200);

    const before = await c.repo.getBot("kitebird");
    const save = await saveBot(
      adminRequest("/api/admin/bot", { method: "PATCH", body: JSON.stringify({ botId: "kitebird", name: "Defaced", greeting: "Defaced", color: "#000000", allowedOrigins: [] }) }, cookie()),
    );
    expect(save.status).toBe(403);
    expect(((await save.json()) as { error: string }).error).toBe("read_only");
    expect(await c.repo.getBot("kitebird")).toEqual(before);

    expect((await upload(adminRequest("/api/admin/documents", { method: "POST" }, cookie()))).status).toBe(403);
  });

  it("every admin route goes through the guard that enforces it", () => {
    const root = path.resolve(import.meta.dirname, "..", "..", "src", "app", "api", "admin");
    const routes = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("route.ts") && !f.startsWith("login"));
    expect(routes.length).toBeGreaterThan(8);
    for (const file of routes) {
      const code = readFileSync(path.join(root, file), "utf8");
      const handlers = code.match(/export async function (GET|POST|PATCH|PUT|DELETE)\b/g) ?? [];
      const guards = code.match(/await adminApiGuard\(request\)/g) ?? [];
      expect(guards.length, file).toBe(handlers.length);
    }
  });

  it("one visitor cannot sign the others out or lock the sign-in page", async () => {
    const c = publicDemo();
    await c.ready;
    const out = await logout(adminRequest("/api/admin/logout", { method: "POST" }, cookie()));
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await listDocuments(adminRequest("/api/admin/documents", {}, cookie()))).status).toBe(200);

    const attempt = (password: string) => login(post("/api/admin/login", { email: "admin@kitebird.example", password }, { origin: APP }));
    for (let i = 0; i < 40; i++) await attempt("wrong");
    expect((await attempt(EXAMPLE_ADMIN_PASSWORD)).status).toBe(200);
  });

  it("masks contact details before anything is stored", async () => {
    const c = publicDemo();
    await withSamples(c, ["faq.md"]);
    const message = "Call me on +1 415 555 0134 or write to jane.doe@example.com about my order";
    const events = await readEvents(await chat(post("/api/chat", { botId: "kitebird", message }, { origin: CUSTOMER })));
    const { conversationId } = events[0]?.data as { conversationId: string };
    const response = await handoff(
      post("/api/handoff", { botId: "kitebird", conversationId, email: "jane.doe@example.com", name: "Jane Doe", question: message }, { origin: CUSTOMER }),
    );
    expect(response.status).toBe(201);

    const stored = JSON.stringify([await c.repo.listMessages(conversationId), await c.repo.listTickets(), await c.repo.listOutbox(10)]);
    // The whole phone number, not just "555": random ids contain those digits now and then.
    expect(stored).not.toMatch(/jane|doe|415\D{0,3}555/i);
    expect((await c.repo.listTickets())[0]).toMatchObject({ email: "j***@example.com", name: "J***" });
  });

  it("shows nobody what other visitors typed, in no admin view", async () => {
    const c = publicDemo();
    await c.ready;
    await ensureDemoData(c, SAMPLES);
    const rude = "Zorbulate the frobnicator";
    for (let i = 0; i < 3; i++) await (await chat(post("/api/chat", { botId: "kitebird", message: `${rude} ${i}` }, { origin: CUSTOMER }))).text();
    const [mine] = await c.repo.listConversations(1, 0);
    const reply = (await c.repo.listMessages(mine?.id ?? "")).at(-1);
    await c.repo.setFeedback(reply?.id ?? "", -1);
    await handoff(post("/api/handoff", { botId: "kitebird", conversationId: mine?.id, email: "x@frobnicator.example", question: rude }, { origin: CUSTOMER }));

    const seen = hideVisitorText(c.repo);
    const everything = async (repo: Container["repo"]) => {
      const conversations = await repo.listConversations(100, 0);
      const tickets = await repo.listTickets();
      return JSON.stringify([
        conversations,
        await Promise.all(conversations.map((v) => repo.listMessages(v.id))),
        await Promise.all(conversations.map(async (v) => repo.getMessage((await repo.listMessages(v.id))[0]?.id ?? ""))),
        tickets,
        await Promise.all(tickets.map((t) => repo.getTicket(t.id))),
        await repo.listOutbox(100),
        await repo.getAnalytics("2000-01-01", 14),
      ]);
    };
    expect(await everything(c.repo)).toMatch(/frobnicator/i);
    expect(await everything(seen)).not.toMatch(/frobnicator/i);

    const analytics = await seen.getAnalytics("2000-01-01", 14);
    expect(analytics.unansweredQuestions.filter((q) => q.question === HIDDEN_TEXT)).toMatchObject([{ count: 3 }]);
    expect((await seen.listTickets()).map((t) => t.email)).toContain("sam.rider@example.com");
    expect(await seen.countConversations()).toBe(await c.repo.countConversations());
  });

  it("starts on a public URL without secrets and drops every paid key", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      APP_URL: "https://demo.example.com",
      ADMIN_EMAIL: "admin@kitebird.example",
      ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD,
      PUBLIC_DEMO: "true",
      ANTHROPIC_API_KEY: "a",
      OPENAI_API_KEY: "b",
      SLACK_WEBHOOK_URL: "c",
      TELEGRAM_BOT_TOKEN: "d",
      RESEND_API_KEY: "e",
    });
    expect(config.DEMO_DATA).toBe(true);
    for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "SLACK_WEBHOOK_URL", "TELEGRAM_BOT_TOKEN", "RESEND_API_KEY"] as const) {
      expect(config[key], key).toBeUndefined();
    }
  });
});

describe("demo data", () => {
  it("fills an empty database once, and a reset forgets what visitors left", async () => {
    const c = (container = testContainer());
    await c.ready;
    await ensureDemoData(c, SAMPLES);
    const conversations = await c.repo.countConversations();
    expect(conversations).toBeGreaterThan(20);
    expect(await c.repo.listTickets("open")).toHaveLength(3);
    const newest = (await c.repo.listConversations(1, 0))[0];
    expect(Date.parse(newest?.updatedAt ?? "")).toBeLessThanOrEqual(Date.now());

    await ensureDemoData(c, SAMPLES);
    expect(await c.repo.countConversations()).toBe(conversations);

    const ticket = await c.handoff.createTicket({ botId: "kitebird", conversationId: null, email: "v@example.com", name: null, question: "Visitor question" });
    const docs = (await c.repo.listDocuments()).map((d) => d.id);
    await resetDemoData(c, SAMPLES);
    expect(await c.repo.getTicket(ticket.id)).toBeNull();
    expect(JSON.stringify(await c.repo.listOutbox(100))).not.toContain("Visitor question");
    expect(await c.repo.countConversations()).toBe(conversations);
    expect((await c.repo.listDocuments()).map((d) => d.id)).toEqual(docs);
  });

  it("never sends the fictional conversations to a paid model or a live channel", async () => {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input instanceof Request ? input.url : input));
      throw new Error("no network in tests");
    }) as typeof fetch;
    try {
      const c = (container = testContainer({
        env: { LLM_PROVIDER: "auto", ANTHROPIC_API_KEY: "test-key", SLACK_WEBHOOK_URL: "https://hooks.slack.example/x", RESEND_API_KEY: "k", EMAIL_FROM: "a@example.com", EMAIL_TO: "b@example.com" },
      }));
      await c.ready;
      await ensureDemoData(c, SAMPLES);
      expect(calls).toEqual([]);
      const outbox = await c.repo.listOutbox(100);
      expect(outbox.length).toBeGreaterThan(0);
      expect(outbox.every((o) => o.status === "demo")).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("finishes documents that a stopped server left in the queue", async () => {
    const c = (container = testContainer());
    await withSamples(c, ["faq.md"]);
    const [doc] = await c.repo.listDocuments();
    await c.repo.updateDocument(doc?.id ?? "", { status: "processing" });
    expect(await c.ingestion.resume()).toBe(1);
    await c.ingestion.whenIdle();
    expect((await c.repo.listDocuments())[0]?.status).toBe("ready");
  });
});

describe("offline", () => {
  it("reports the hashing fallback instead of failing when no model is cached", async () => {
    const config = loadConfig({ MODEL_CACHE_DIR: ".cache/none", ALLOW_MODEL_DOWNLOAD: "false" });
    const provider = createEmbedderProvider(config, testLogger);
    expect((await provider.get()).provider).toBe("hash");
    expect(provider.status()?.fallbackReason).toMatch(/Local model unavailable/);
  });
});

const quiet = () => undefined;
const testLogger = { debug: quiet, info: quiet, warn: quiet, error: quiet };
