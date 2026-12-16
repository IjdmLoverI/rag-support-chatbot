import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as chat } from "@/app/api/chat/route";
import { POST as feedback } from "@/app/api/feedback/route";
import { POST as handoff } from "@/app/api/handoff/route";
import { setContainerForTests, type Container } from "@/lib/container";
import { testContainer, withSamples } from "../support/container";
import { CUSTOMER, post, readEvents } from "./helpers";

let container: Container;
let conversationId: string;
let messageId: string;

beforeAll(async () => {
  container = testContainer();
  await withSamples(container, ["battery-care-and-charging.md", "faq.md"]);
  const events = await readEvents(
    await chat(post("/api/chat", { botId: "kitebird", message: "How long does a full charge of the Glide take?" }, { origin: CUSTOMER })),
  );
  ({ conversationId, messageId } = events[0]?.data as { conversationId: string; messageId: string });
}, 60_000);

afterAll(() => {
  container.repo.close();
  setContainerForTests(undefined);
});

describe("POST /api/feedback", () => {
  const send = (body: Record<string, unknown>) =>
    feedback(post("/api/feedback", { botId: "kitebird", conversationId, messageId, ...body }, { origin: CUSTOMER }));

  it("stores thumbs up, down and clearing", async () => {
    expect((await send({ value: "up" })).status).toBe(200);
    expect((await container.repo.getMessage(messageId))?.feedback).toBe(1);
    await send({ value: "down" });
    expect((await container.repo.getMessage(messageId))?.feedback).toBe(-1);
    await send({ value: "none" });
    expect((await container.repo.getMessage(messageId))?.feedback).toBe(0);
  });

  it("refuses to rate a message from another conversation", async () => {
    const response = await send({ value: "up", conversationId: "00000000-0000-4000-8000-000000000001" });
    expect(response.status).toBe(404);
  });

  it("validates the value", async () => {
    expect((await send({ value: "meh" })).status).toBe(400);
  });
});

describe("POST /api/handoff", () => {
  const send = (body: Record<string, unknown>, origin = CUSTOMER) =>
    handoff(post("/api/handoff", { botId: "kitebird", ...body }, { origin }));

  it("creates a ticket with the transcript and records a notification per channel", async () => {
    const response = await send({ conversationId, email: "sam@example.com", name: "Sam", question: "Can I pay with crypto?" });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { ticket: { id: string; ref: string } };
    expect(body.ticket.ref).toMatch(/^KB-\d{4}$/);

    const ticket = await container.repo.getTicket(body.ticket.id);
    expect(ticket).toMatchObject({ email: "sam@example.com", name: "Sam", status: "open", conversationId });
    expect(ticket?.transcript.map((l) => l.role)).toEqual(["user", "assistant"]);

    const outbox = await container.repo.listOutbox(10);
    expect(outbox.map((o) => o.channel).sort()).toEqual(["email", "slack", "telegram"]);
    expect(outbox.every((o) => o.status === "demo" && o.body.includes(body.ticket.ref))).toBe(true);
  });

  it("numbers tickets sequentially", async () => {
    const a = (await (await send({ email: "a@example.com", question: "First question" })).json()) as { ticket: { ref: string } };
    const b = (await (await send({ email: "b@example.com", question: "Second question" })).json()) as { ticket: { ref: string } };
    expect(Number(b.ticket.ref.slice(3))).toBe(Number(a.ticket.ref.slice(3)) + 1);
  });

  it("works without a conversation and ignores a conversation from another bot", async () => {
    const response = await send({ conversationId: "00000000-0000-4000-8000-000000000002", email: "c@example.com", question: "Hello there" });
    const { ticket } = (await response.json()) as { ticket: { id: string } };
    expect((await container.repo.getTicket(ticket.id))?.conversationId).toBeNull();
  });

  it("validates email and question with helpful messages", async () => {
    const badEmail = await send({ email: "not-an-email", question: "Valid question" });
    expect(badEmail.status).toBe(400);
    expect(((await badEmail.json()) as { message: string }).message).toMatch(/email/i);
    const badQuestion = await send({ email: "ok@example.com", question: "x" });
    expect(((await badQuestion.json()) as { message: string }).message).toMatch(/question/i);
  });

  it("blocks disallowed origins", async () => {
    expect((await send({ email: "ok@example.com", question: "Valid question" }, "https://evil.example")).status).toBe(403);
  });
});
