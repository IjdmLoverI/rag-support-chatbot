import { afterEach, describe, expect, it } from "vitest";
import { passesGate, type ChatEvent } from "@/lib/chat/service";
import { setContainerForTests, type Container } from "@/lib/container";
import { createLogger } from "@/lib/guard/logger";
import { AnthropicProvider } from "@/lib/llm/anthropic";
import { ExtractiveProvider } from "@/lib/llm/extractive";
import { ProviderIncompleteError, ProviderRefusalError, type AnswerProvider, type AnswerUsage } from "@/lib/llm/types";
import { testContainer, withSamples } from "../support/container";
import { anthropicStream } from "../support/sse";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

const QUESTION = "How long does it take to fully charge a Glide from flat?";
const USAGE: AnswerUsage = { model: "test-model", stopReason: "end_turn", inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 40 };

/** A model that writes `pieces`, reports its usage and then ends or fails. */
const model = (pieces: string[], failure?: Error): AnswerProvider => ({
  id: "anthropic",
  label: "Claude (test)",
  model: "test-model",
  async *stream() {
    for (const text of pieces) yield { type: "text", text };
    yield { type: "usage", usage: USAGE };
    if (failure) throw failure;
  },
});

async function setup(provider: AnswerProvider) {
  const log: Record<string, unknown>[] = [];
  container = testContainer({ provider, logger: createLogger("info", (line) => log.push(JSON.parse(line) as Record<string, unknown>)) });
  await withSamples(container, ["battery-care-and-charging.md", "faq.md"]);
  return { c: container, log };
}

async function ask(c: Container, options: { conversationId?: string; signal?: AbortSignal; onEvent?: (e: ChatEvent) => void } = {}) {
  const events: ChatEvent[] = [];
  for await (const event of c.chat.handle({ botId: "kitebird", message: QUESTION, origin: null, ipHash: null, ...options })) {
    events.push(event);
    options.onEvent?.(event);
  }
  const { conversationId } = events[0] as Extract<ChatEvent, { type: "meta" }>;
  const saved = (await c.repo.listMessages(conversationId)).at(-1);
  const streamed = events.flatMap((e) => (e.type === "delta" ? e.text : [])).join("");
  return { events, conversationId, saved, streamed, last: events.at(-1) };
}

describe("what a model reply counts as", () => {
  it.each<[string, string[], boolean, string | RegExp]>([
    ["an answer", ["A full charge takes ", "4.5 hours [1]."], true, "A full charge takes 4.5 hours [1]."],
    ["a short answer that starts like the marker", ["N", "o."], true, "No."],
    ["the marker", ["NO_ANSWER: Sorry, not in the help centre."], false, "Sorry, not in the help centre."],
    ["the marker in pieces", ["NO_", "ANSWER", ": ", "Sorry."], false, "Sorry."],
    ["the marker in bold", ["**NO_", "ANSWER:** Sorry."], false, "Sorry."],
    ["the marker without a colon", ["NO_ANSWER Sorry."], false, "Sorry."],
    ["the marker alone", ["NO_ANSWER"], false, /couldn't find that/],
    ["the marker after a sentence", ["I checked the passages. ", "NO_ANSWER: Sorry."], false, "I checked the passages. Sorry."],
    ["nothing at all", [], false, /couldn't find that/],
    ["only spaces", [" ", "\n"], false, /couldn't find that/],
  ])("%s", async (_name, pieces, answered, text) => {
    const { c } = await setup(model(pieces));
    const { last, saved, streamed } = await ask(c);
    expect(last).toMatchObject({ type: "done", answered, handoffSuggested: !answered });
    if (typeof text === "string") expect(saved?.content).toBe(text);
    else expect(saved?.content).toMatch(text);
    expect(saved?.answered).toBe(answered);
    expect((last as { text: string }).text).toBe(saved?.content);
    if (!pieces[0]?.startsWith("I checked")) expect(streamed).not.toContain("NO_");
  });

  it.each([
    ["a refusal", new ProviderRefusalError("declined"), /can't help with that one/],
    ["a cut-off answer", new ProviderIncompleteError("max_tokens"), /trouble answering/],
    ["a failed call", new Error("529 overloaded"), /trouble answering/],
  ])("%s is not saved as an answer and offers a person", async (_name, failure, text) => {
    const { c, log } = await setup(model(["If you use the"], failure));
    const { last, saved } = await ask(c);
    expect(last).toMatchObject({ type: "error", handoffSuggested: true });
    expect(saved).toMatchObject({ answered: false, citations: [] });
    expect(saved?.content).toMatch(text);
    expect(log.find((l) => l.event === "chat.provider_error")).toMatchObject({ llm: { outputTokens: 40 } });
  });
});

describe("who gets a question the documents half cover", () => {
  it("a model does, demo mode hands it over", () => {
    const confidence = { coverage: 0.4, topCosine: 0.2, answerable: false, relevant: true };
    expect(passesGate(model([]), confidence)).toBe(true);
    expect(passesGate(new ExtractiveProvider(), confidence)).toBe(false);
  });
});

describe("the log line of a model answer", () => {
  it("has the model, tokens, stop reason and times", async () => {
    const { c, log } = await setup(model(["A full charge takes 4.5 hours [1]."]));
    await ask(c);
    const lines = log.filter((l) => l.event === "chat.answer");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ uncited: false, llm: { ...USAGE, firstTokenMs: expect.any(Number), ms: expect.any(Number) } });
  });

  it("marks an answer that cites nothing", async () => {
    const { c, log } = await setup(model(["About 4.5 hours."]));
    await ask(c);
    expect(log.find((l) => l.event === "chat.answer")).toMatchObject({ answered: true, uncited: true });
  });
});

describe("a visitor who leaves before the first word", () => {
  it("can go on with the conversation: the empty reply is not sent to the model", async () => {
    const bodies: { messages: { role: string; content: string }[] }[] = [];
    const leave = new AbortController();
    const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as (typeof bodies)[number]);
      if (bodies.length === 1) {
        leave.abort();
        throw new DOMException("aborted", "AbortError");
      }
      return anthropicStream(["4.5 hours [1]."]);
    }) as unknown as typeof fetch;
    const { c } = await setup(
      new AnthropicProvider({ apiKey: "k", model: "claude-opus-5-5", effort: "low", maxTokens: 4096, timeoutMs: 5000, fallbacks: true, filterInjection: true, fetch: fetchImpl, maxRetries: 0 }),
    );
    const first = await ask(c, { signal: leave.signal });
    expect(first.saved).toMatchObject({ role: "assistant", content: "", answered: null });

    const second = await ask(c, { conversationId: first.conversationId });
    expect(second.last).toMatchObject({ type: "done", answered: true });
    expect(bodies[1]?.messages.length).toBe(2);
    expect(bodies[1]?.messages.every((m) => m.content.trim())).toBe(true);
  });
});
