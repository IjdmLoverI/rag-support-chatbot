import { afterEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/chat/route";
import type { ChatEvent } from "@/lib/chat/service";
import { setContainerForTests, type Container } from "@/lib/container";
import { createLogger, type LogLevel } from "@/lib/guard/logger";
import { ExtractiveProvider } from "@/lib/llm/extractive";
import type { AnswerProvider } from "@/lib/llm/types";
import { testContainer, withSamples } from "../support/container";
import { CUSTOMER, post } from "./helpers";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

const QUESTION = "How long does it take to fully charge a Glide from flat?";

/** Streams two pieces and, like the Anthropic and OpenAI SDKs, throws once the request is aborted. */
const sdkLikeProvider: AnswerProvider = {
  id: "anthropic",
  label: "Claude (test)",
  model: "test",
  async *stream(request) {
    yield { type: "text", text: "A full charge of the Glide [1] " };
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (request.signal?.aborted) throw Object.assign(new Error("Request was aborted."), { name: "AbortError" });
    yield { type: "text", text: "takes about 4.5 hours [1]." };
  },
};

async function setup(provider: AnswerProvider) {
  const levels: LogLevel[] = [];
  const events: string[] = [];
  container = testContainer({
    provider,
    logger: createLogger("debug", (line, level) => {
      levels.push(level);
      events.push((JSON.parse(line) as { event: string }).event);
    }),
  });
  await withSamples(container, ["battery-care-and-charging.md", "faq.md"]);
  return { levels, events, container };
}

async function lastAssistant(c: Container, conversationId: string) {
  for (let i = 0; i < 100; i++) {
    const messages = await c.repo.listMessages(conversationId);
    const reply = messages.find((m) => m.role === "assistant");
    if (reply) return reply;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("no assistant message was saved");
}

describe("a visitor who leaves mid-answer", () => {
  it("is not logged as a provider failure or saved as unanswered (real-mode SDK abort)", async () => {
    const { levels, events, container: c } = await setup(sdkLikeProvider);
    const abort = new AbortController();
    const seen: ChatEvent[] = [];
    for await (const event of c.chat.handle({ botId: "kitebird", message: QUESTION, origin: null, ipHash: null, signal: abort.signal })) {
      seen.push(event);
      if (event.type === "delta") abort.abort();
    }
    expect(seen.map((e) => e.type)).not.toContain("error");
    expect(seen.map((e) => e.type)).not.toContain("done");
    const conversationId = (seen[0] as Extract<ChatEvent, { type: "meta" }>).conversationId;
    const reply = await lastAssistant(c, conversationId);
    expect(reply.answered).toBeNull();
    expect(reply.content).toBe("A full charge of the Glide [1]");
    expect(levels).not.toContain("error");
    expect(events).toContain("chat.abandoned");

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const stats = await c.repo.getAnalytics(since, 2);
    expect(stats.unanswered).toBe(0);
    expect(stats.answered).toBe(0);
    expect(stats.daily.reduce((n, d) => n + d.answered, 0)).toBe(0);
  });

  it("does not save a cut-off demo answer as answered", async () => {
    const { container: c } = await setup(new ExtractiveProvider({ delayMs: 1 }));
    const abort = new AbortController();
    let conversationId = "";
    let deltas = 0;
    for await (const event of c.chat.handle({ botId: "kitebird", message: QUESTION, origin: null, ipHash: null, signal: abort.signal })) {
      if (event.type === "meta") conversationId = event.conversationId;
      if (event.type === "delta" && ++deltas === 3) abort.abort();
    }
    const reply = await lastAssistant(c, conversationId);
    expect(reply.answered).toBeNull();
  });

  it("saves the abandoned answer when the response stream is cancelled", async () => {
    const { levels, container: c } = await setup(new ExtractiveProvider({ delayMs: 5 }));
    const response = await POST(post("/api/chat", { botId: "kitebird", message: QUESTION }, { origin: CUSTOMER }));
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    const conversationId = (JSON.parse(/data: (.*)/.exec(first)?.[1] ?? "{}") as { conversationId: string }).conversationId;
    await reader.cancel();
    const reply = await lastAssistant(c, conversationId);
    expect(reply.answered).toBeNull();
    expect(levels).not.toContain("error");
  });
});
