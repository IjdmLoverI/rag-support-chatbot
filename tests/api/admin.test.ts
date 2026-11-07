import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PATCH as updateBot } from "@/app/api/admin/bot/route";
import { DELETE as deleteDocument, GET as getDocument } from "@/app/api/admin/documents/[id]/route";
import { POST as reindexDocument } from "@/app/api/admin/documents/[id]/reindex/route";
import { POST as importSamples } from "@/app/api/admin/documents/import-samples/route";
import { GET as listDocuments, POST as uploadDocuments } from "@/app/api/admin/documents/route";
import { POST as addUrl } from "@/app/api/admin/documents/url/route";
import { POST as login } from "@/app/api/admin/login/route";
import { GET as retrieval } from "@/app/api/admin/retrieval/route";
import { PATCH as updateTicket } from "@/app/api/admin/tickets/[id]/route";
import { setContainerForTests, type Container } from "@/lib/container";
import type { DocumentRecord } from "@/lib/db/types";
import { SAMPLES, testContainer } from "../support/container";
import { adminRequest, APP, params, post } from "./helpers";

let container: Container;
const fetched: string[] = [];

beforeAll(async () => {
  container = testContainer({
    env: { URL_FETCH_ALLOW_PRIVATE: "true" },
    fetchImpl: async (input) => {
      fetched.push(String(input));
      return new Response(
        "<html><head><title>Gift cards</title></head><body><main><h1>Gift cards</h1><p>Gift cards from $25 to $500 never expire.</p></main></body></html>",
        { headers: { "content-type": "text/html" } },
      );
    },
  });
  await container.ready;
});

afterAll(() => {
  container.repo.close();
  setContainerForTests(undefined);
});

describe("admin login", () => {
  it("sets a session cookie for the demo credentials", async () => {
    const response = await login(post("/api/admin/login", { email: "admin@kitebird.example", password: "test-password" }, { origin: APP }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/^ragbot_admin=.+HttpOnly/);
  });

  it("rejects wrong passwords and cross-site posts", async () => {
    expect((await login(post("/api/admin/login", { email: "admin@kitebird.example", password: "nope" }, { origin: APP }))).status).toBe(401);
    expect((await login(post("/api/admin/login", { email: "admin@kitebird.example", password: "test-password" }, { origin: "https://evil.example" }))).status).toBe(403);
  });
});

describe("admin API authorization", () => {
  it("requires a session", async () => {
    expect((await listDocuments(new Request(`${APP}/api/admin/documents`))).status).toBe(401);
  });

  it("blocks state changes from another origin even with a session", async () => {
    const request = adminRequest("/api/admin/documents/reindex", { method: "POST" });
    request.headers.set("origin", "https://evil.example");
    const { POST } = await import("@/app/api/admin/documents/reindex/route");
    expect((await POST(request)).status).toBe(403);
  });
});

describe("documents", () => {
  let uploaded: DocumentRecord;

  it("accepts multipart uploads, rejects unsupported files and reports duplicates", async () => {
    const form = new FormData();
    const md = await readFile(path.join(SAMPLES, "faq.md"));
    form.append("files", new File([md], "faq.md", { type: "text/markdown" }));
    form.append("files", new File([new Uint8Array([1, 0, 2])], "virus.exe", { type: "application/octet-stream" }));
    const response = await uploadDocuments(adminRequest("/api/admin/documents", { method: "POST", body: form }));
    expect(response.status).toBe(202);
    const { results } = (await response.json()) as { results: { ok: boolean; filename: string; document?: DocumentRecord; error?: string }[] };
    expect(results[0]).toMatchObject({ ok: true, filename: "faq.md" });
    expect(results[1]).toMatchObject({ ok: false, filename: "virus.exe" });
    uploaded = results[0]?.document as DocumentRecord;

    await container.ingestion.whenIdle();
    const again = new FormData();
    again.append("files", new File([md], "faq-copy.md"));
    const dup = (await (await uploadDocuments(adminRequest("/api/admin/documents", { method: "POST", body: again }))).json()) as {
      results: { duplicate: boolean }[];
    };
    expect(dup.results[0]?.duplicate).toBe(true);
  });

  it("indexes in the background and exposes chunks", async () => {
    await container.ingestion.whenIdle();
    const response = await getDocument(adminRequest(`/api/admin/documents/${uploaded.id}`), params({ id: uploaded.id }));
    const body = (await response.json()) as { document: DocumentRecord; chunks: { headingPath: string[]; dimensions: number }[] };
    expect(body.document.status).toBe("ready");
    expect(body.document.chunkCount).toBe(body.chunks.length);
    expect(body.chunks.length).toBeGreaterThan(3);
    expect(body.chunks[0]?.dimensions).toBe(512);
    expect(body.chunks.every((c) => c.headingPath.length > 0)).toBe(true);
  });

  it("adds a URL through the (mocked) fetcher", async () => {
    const response = await addUrl(
      adminRequest("/api/admin/documents/url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: "http://localhost:3211/help/gift-cards" }),
      }),
    );
    expect(response.status).toBe(202);
    const { document } = (await response.json()) as { document: DocumentRecord };
    expect(document.source).toBe("url");
    expect(fetched).toEqual(["http://localhost:3211/help/gift-cards"]);
    await container.ingestion.whenIdle();
    expect((await container.repo.getDocument(document.id))?.title).toBe("Gift cards");
  });

  it("re-indexes and deletes", async () => {
    const before = await container.repo.getIndexVersion();
    expect((await reindexDocument(adminRequest(`/api/admin/documents/${uploaded.id}/reindex`, { method: "POST" }), params({ id: uploaded.id }))).status).toBe(202);
    await container.ingestion.whenIdle();
    expect(await container.repo.getIndexVersion()).toBeGreaterThan(before);

    expect((await deleteDocument(adminRequest(`/api/admin/documents/${uploaded.id}`, { method: "DELETE" }), params({ id: uploaded.id }))).status).toBe(200);
    expect(await container.repo.getDocument(uploaded.id)).toBeNull();
    expect(await container.repo.listChunks(uploaded.id)).toEqual([]);
    expect((await deleteDocument(adminRequest(`/api/admin/documents/${uploaded.id}`, { method: "DELETE" }), params({ id: uploaded.id }))).status).toBe(404);
  });

  it("imports the sample help centre and flags the planted prompt injection", async () => {
    const response = await importSamples(adminRequest("/api/admin/documents/import-samples", { method: "POST" }));
    expect(response.status).toBe(202);
    await container.ingestion.whenIdle();
    const docs = await container.repo.listDocuments();
    const tips = docs.find((d) => d.filename === "community-tips-forum-export.md");
    expect(tips?.flags).toContain("possible-prompt-injection");
    expect(docs.filter((d) => d.flags.length && d.filename !== "community-tips-forum-export.md")).toEqual([]);
  }, 60_000);

  it("runs the retrieval playground", async () => {
    const response = await retrieval(adminRequest("/api/admin/retrieval?q=what%20does%20E04%20mean&mode=hybrid"));
    const body = (await response.json()) as { passages: { documentTitle: string; bm25Rank: number | null }[]; confidence: { answerable: boolean } };
    expect(body.confidence.answerable).toBe(true);
    expect(body.passages[0]?.documentTitle).toMatch(/error codes/i);
  });
});

describe("bot settings and tickets", () => {
  it("updates the bot and validates origins", async () => {
    const send = (allowedOrigins: string[]) =>
      updateBot(
        adminRequest("/api/admin/bot", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ botId: "kitebird", name: "Kitebird Help", greeting: "Hello!", color: "#1D4ED8", allowedOrigins }),
        }),
      );
    expect((await send(["https://shop.example.com"])).status).toBe(200);
    const bot = await container.repo.getBot("kitebird");
    expect(bot).toMatchObject({ greeting: "Hello!", color: "#1d4ed8", allowedOrigins: ["https://shop.example.com"] });
    expect((await send(["javascript:alert(1)"])).status).toBe(400);
    expect((await send(["https://shop.example.com/path"])).status).toBe(400);
  });

  it("closes and reopens a ticket", async () => {
    const ticket = await container.handoff.createTicket({ botId: "kitebird", conversationId: null, email: "z@example.com", name: null, question: "Help me" });
    const patch = (status: string) =>
      updateTicket(
        adminRequest(`/api/admin/tickets/${ticket.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) }),
        params({ id: ticket.id }),
      );
    expect((await patch("closed")).status).toBe(200);
    expect((await container.repo.getTicket(ticket.id))?.status).toBe("closed");
    expect((await patch("open")).status).toBe(200);
    expect((await patch("deleted")).status).toBe(400);
  });
});
