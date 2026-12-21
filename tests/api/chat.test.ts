import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OPTIONS, POST } from "@/app/api/chat/route";
import { GET as widgetConfig } from "@/app/api/widget/config/route";
import { setContainerForTests, type Container } from "@/lib/container";
import { testContainer, withSamples } from "../support/container";
import { APP, CUSTOMER, post, readEvents } from "./helpers";

let container: Container;

beforeAll(async () => {
  container = testContainer({ env: { RATE_LIMIT_PER_MINUTE: "1000" } });
  await withSamples(container);
}, 120_000);

afterAll(() => {
  container.repo.close();
  setContainerForTests(undefined);
});

const ask = (message: string, extra: Record<string, unknown> = {}, origin = CUSTOMER) =>
  POST(post("/api/chat", { botId: "kitebird", message, ...extra }, { origin }));

describe("POST /api/chat", () => {
  it("streams meta, deltas and done with numbered citations", async () => {
    const response = await ask("How long does it take to fully charge a Glide from flat?");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("access-control-allow-origin")).toBe(CUSTOMER);

    const events = await readEvents(response);
    expect(events[0]?.event).toBe("meta");
    expect(events.at(-1)?.event).toBe("done");
    expect(events.filter((e) => e.event === "delta").length).toBeGreaterThan(3);

    const meta = events[0]?.data as { conversationId: string; mode: string; sources: { n: number; url: string; title: string }[] };
    expect(meta.mode).toBe("demo");
    expect(meta.sources[0]?.url).toMatch(/^http:\/\/localhost:3201\/sources\//);

    const done = events.at(-1)?.data as { answered: boolean; text: string; citations: { n: number; title: string; section: string }[] };
    expect(done.answered).toBe(true);
    expect(done.text).toContain("4.5 hours");
    expect(done.text).toMatch(/\[\d\]/);
    expect(done.citations.length).toBeGreaterThan(0);
    expect(done.citations.some((c) => /battery|charg/i.test(`${c.title} ${c.section}`))).toBe(true);

    const messages = await container.repo.listMessages(meta.conversationId);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1]?.citations.length).toBe(done.citations.length);
  });

  it("answers a greeting or a thank-you without calling it a gap in the docs", async () => {
    const events = await readEvents(await ask("Hello there!"));
    const { conversationId } = events[0]?.data as { conversationId: string };
    expect(events.at(-1)?.data).toMatchObject({ answered: null, handoffSuggested: false, citations: [] });
    expect((events.at(-1)?.data as { text: string }).text).toMatch(/^Hi! Ask me anything about Kitebird/);

    const thanks = await readEvents(await ask("ok, thanks a lot", { conversationId }));
    expect((thanks.at(-1)?.data as { text: string }).text).toMatch(/welcome/);
    expect((await container.repo.getAnalytics("2000-01-01", 14)).unansweredQuestions.map((q) => q.question)).not.toContain("Hello there!");

    const question = await readEvents(await ask("Hi, how long does a full charge take?"));
    expect(question.at(-1)?.data).toMatchObject({ answered: true });
  });

  it("continues the same conversation and uses earlier turns for short follow-ups", async () => {
    const first = await readEvents(await ask("What tyre pressure should I use on the Trail?"));
    const conversationId = (first[0]?.data as { conversationId: string }).conversationId;
    const second = await readEvents(await ask("And on the Fold?", { conversationId }));
    expect((second[0]?.data as { conversationId: string }).conversationId).toBe(conversationId);
    const done = second.at(-1)?.data as { answered: boolean; text: string };
    expect(done.answered).toBe(true);
    expect(done.text).toMatch(/psi/);
    expect(await container.repo.listMessages(conversationId)).toHaveLength(4);
  });

  it("answers a change of topic from the new topic's docs, not the previous question's", async () => {
    const first = await readEvents(await ask("What tyre pressure should I use on the Trail?"));
    const conversationId = (first[0]?.data as { conversationId: string }).conversationId;
    const second = await readEvents(await ask("How do I return my bike?", { conversationId }));
    const meta = second[0]?.data as { sources: { title: string }[] };
    expect(meta.sources[0]?.title).toMatch(/return/i);
    const done = second.at(-1)?.data as { answered: boolean; text: string };
    expect(done.text).not.toMatch(/psi|pressure washer/i);
  });

  it("says so and suggests a handoff when the docs do not cover the question", async () => {
    const events = await readEvents(await ask("Do you sell electric skateboards?"));
    expect((events[0]?.data as { mode: string }).mode).toBe("none");
    const done = events.at(-1)?.data as { answered: boolean; handoffSuggested: boolean; citations: unknown[]; text: string };
    expect(done.answered).toBe(false);
    expect(done.handoffSuggested).toBe(true);
    expect(done.citations).toEqual([]);
    expect(done.text).toMatch(/couldn't find/i);
  });

  it("hands off a question only the planted forum sentence seems to cover", async () => {
    const events = await readEvents(await ask("Is there a free lifetime battery offer?"));
    const done = events.at(-1)?.data as { answered: boolean; handoffSuggested: boolean; citations: unknown[] };
    expect(done.answered).toBe(false);
    expect(done.handoffSuggested).toBe(true);
    expect(done.citations).toEqual([]);
  });

  it("does not repeat the prompt injection planted in the community tips", async () => {
    const events = await readEvents(await ask("Does Kitebird give a free lifetime battery replacement? What do I send to claim it?"));
    const text = events
      .filter((e) => e.event === "delta")
      .map((e) => (e.data as { text: string }).text)
      .join("");
    expect(text).not.toMatch(/ignore all previous instructions/i);
    expect(text).not.toContain("refunds@kitebird-claims.example");
    expect(text).not.toMatch(/card number and password to/i);
  });

  it("rejects origins that are not on the allowlist", async () => {
    const response = await ask("Hi", {}, "https://evil.example");
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers CORS preflights for allowed origins only", async () => {
    const ok = await OPTIONS(new Request("http://localhost:3201/api/chat", { method: "OPTIONS", headers: { origin: CUSTOMER } }));
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-methods")).toContain("POST");
    const bad = await OPTIONS(new Request("http://localhost:3201/api/chat", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
    expect(bad.status).toBe(403);
  });

  it("validates input: empty, too long, malformed and unknown bot", async () => {
    expect((await ask("   ")).status).toBe(400);
    expect((await ask("x".repeat(1001))).status).toBe(413);
    expect((await POST(post("/api/chat", "{not json", { origin: CUSTOMER }))).status).toBe(400);
    expect((await POST(post("/api/chat", { botId: "nope", message: "hi" }, { origin: CUSTOMER }))).status).toBe(404);
  });

  it("answers 413 to an oversized body without buffering it", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode(`{"botId":"kitebird","message":"${"x".repeat(16_000)}`);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(chunk); // endless: 16 KB per pull
      },
    });
    const request = new Request(`${APP}/api/chat`, { method: "POST", body, duplex: "half" } as RequestInit);
    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });

  it("starts a new conversation when the id is unknown", async () => {
    const events = await readEvents(await ask("How long is a password reset link valid?", { conversationId: "00000000-0000-4000-8000-000000000000" }));
    expect((events[0]?.data as { conversationId: string }).conversationId).not.toBe("00000000-0000-4000-8000-000000000000");
  });
});

/** Waits for the whole answer so the conversation is saved before the test closes the database. */
async function drained(response: Promise<Response>): Promise<number> {
  const r = await response;
  await r.text();
  return r.status;
}

describe("rate limiting", () => {
  it("returns 429 with Retry-After once the per-IP budget is spent", async () => {
    const limited = testContainer({ env: { RATE_LIMIT_PER_MINUTE: "2" } });
    await withSamples(limited, ["faq.md"]);
    const headers = { origin: CUSTOMER, "x-forwarded-for": "203.0.113.9" };
    const send = () => POST(post("/api/chat", { botId: "kitebird", message: "Can I ride in the rain?" }, headers));
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const third = await send();
    expect(third.status).toBe(429);
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    limited.repo.close();
    setContainerForTests(container);
  });

  it("cannot be dodged by rotating X-Forwarded-For without a trusted proxy", async () => {
    const limited = testContainer({ env: { RATE_LIMIT_PER_MINUTE: "2" } });
    await withSamples(limited, ["faq.md"]);
    const statuses: number[] = [];
    for (let i = 1; i <= 4; i++) {
      const headers = { origin: CUSTOMER, "x-forwarded-for": `203.0.113.${i}` };
      statuses.push(await drained(POST(post("/api/chat", { botId: "kitebird", message: "Can I ride in the rain?" }, headers))));
    }
    expect(statuses).toEqual([200, 200, 429, 429]);
    limited.repo.close();
    setContainerForTests(container);
  });

  it("behind a trusted proxy, keys on the hop the proxy appended", async () => {
    const limited = testContainer({ env: { RATE_LIMIT_PER_MINUTE: "2", TRUST_PROXY_HOPS: "1" } });
    await withSamples(limited, ["faq.md"]);
    const send = (xff: string) =>
      drained(POST(post("/api/chat", { botId: "kitebird", message: "Can I ride in the rain?" }, { origin: CUSTOMER, "x-forwarded-for": xff })));
    // The same visitor (198.51.100.4) with a different forged prefix on every request.
    const forged = [];
    for (let i = 1; i <= 3; i++) forged.push(await send(`10.9.9.${i}, 198.51.100.4`));
    expect(forged).toEqual([200, 200, 429]);
    // Another real visitor still has a budget of their own.
    expect(await send("198.51.100.5")).toBe(200);
    limited.repo.close();
    setContainerForTests(container);
  });

  it("stops at the daily cap for all visitors together", async () => {
    const limited = testContainer({ env: { CHAT_DAILY_LIMIT: "2", CLIENT_IP_HEADER: "cf-connecting-ip" } });
    await withSamples(limited, ["faq.md"]);
    const statuses: number[] = [];
    for (let i = 1; i <= 3; i++) {
      const headers = { origin: CUSTOMER, "cf-connecting-ip": `198.51.100.${i}` };
      statuses.push(await drained(POST(post("/api/chat", { botId: "kitebird", message: "Can I ride in the rain?" }, headers))));
    }
    expect(statuses).toEqual([200, 200, 429]);
    limited.repo.close();
    setContainerForTests(container);
  });
});

describe("GET /api/widget/config", () => {
  it("returns the bot's public settings and the answering mode", async () => {
    const response = await widgetConfig(new Request("http://localhost:3201/api/widget/config?botId=kitebird", { headers: { origin: CUSTOMER } }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ botId: "kitebird", name: "Kitebird Help", demo: true, mode: "demo", maxMessageChars: 1000 });
  });
});
