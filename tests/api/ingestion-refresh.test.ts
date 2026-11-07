import { afterEach, describe, expect, it } from "vitest";
import { POST as refresh } from "@/app/api/admin/documents/[id]/refresh/route";
import { setContainerForTests, type Container } from "@/lib/container";
import { stableChunkId } from "@/lib/db/sqlite";
import { DuplicateDocumentError } from "@/lib/ingest/service";
import { testContainer, withSamples } from "../support/container";
import { adminRequest, params } from "./helpers";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

const page = (body: string) =>
  `<html><head><title>Gift cards</title></head><body><main><h1>Gift cards</h1><p>${body}</p></main></body></html>`;

function withPage(initial: string) {
  let html = page(initial);
  const c = testContainer({
    env: { URL_FETCH_ALLOW_PRIVATE: "true" },
    fetchImpl: async () => new Response(html, { headers: { "content-type": "text/html" } }),
  });
  return { c, setPage: (body: string) => (html = page(body)) };
}

describe("refreshing a URL document", () => {
  it("stores the new content hash, so the same page is not ingested twice", async () => {
    const { c, setPage } = withPage("Gift cards from $25 to $500 never expire.");
    container = c;
    await c.ready;
    const { document } = await c.ingestion.addUrl("http://localhost:3211/gift-cards");
    await c.ingestion.whenIdle();
    const oldHash = document.contentHash;

    setPage("Gift cards from $10 to $1000 never expire and work online.");
    const result = await c.ingestion.refreshUrl(document.id);
    await c.ingestion.whenIdle();
    expect(result?.changed).toBe(true);
    const refreshed = await c.repo.getDocument(document.id);
    expect(refreshed?.contentHash).not.toBe(oldHash);
    expect(refreshed?.sizeBytes).toBe(new TextEncoder().encode(page("Gift cards from $10 to $1000 never expire and work online.")).byteLength);

    const again = await c.ingestion.addUrl("http://localhost:3211/gift-cards");
    expect(again.duplicate).toBe(true);
    expect(again.document.id).toBe(document.id);
    expect(await c.repo.listDocuments()).toHaveLength(1);

    // The old version is no longer indexed, so uploading it is not reported as a duplicate.
    const old = await c.ingestion.addFile({ filename: "gift-cards-old.html", mime: "text/html", bytes: new TextEncoder().encode(page("Gift cards from $25 to $500 never expire.")) });
    expect(old.duplicate).toBe(false);
  });

  it("does nothing when the page did not change", async () => {
    const { c } = withPage("Gift cards never expire.");
    container = c;
    await c.ready;
    const { document } = await c.ingestion.addUrl("http://localhost:3211/gift-cards");
    await c.ingestion.whenIdle();
    const before = await c.repo.listChunks(document.id);
    const response = await refresh(adminRequest(`/api/admin/documents/${document.id}/refresh`, { method: "POST" }), params({ id: document.id }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ changed: false, message: expect.stringMatching(/not changed/) });
    expect(c.ingestion.pending).toBe(0);
    expect((await c.repo.listChunks(document.id)).map((x) => x.id)).toEqual(before.map((x) => x.id));
  });

  it("refuses a refresh that would duplicate another document", async () => {
    const { c, setPage } = withPage("Version one.");
    container = c;
    await c.ready;
    const { document } = await c.ingestion.addUrl("http://localhost:3211/gift-cards");
    const twin = page("Version two.");
    await c.ingestion.addFile({ filename: "twin.html", mime: "text/html", bytes: new TextEncoder().encode(twin) });
    setPage("Version two.");
    await expect(c.ingestion.refreshUrl(document.id)).rejects.toBeInstanceOf(DuplicateDocumentError);
  });
});

describe("chunk ids", () => {
  it("survive a re-index, so stored citation links keep working", async () => {
    container = testContainer();
    await withSamples(container, ["faq.md"]);
    const [doc] = await container.repo.listDocuments();
    const before = (await container.repo.listChunks(doc?.id as string)).map((c) => c.id);
    await container.ingestion.reindex(doc?.id as string);
    await container.ingestion.whenIdle();
    const after = (await container.repo.listChunks(doc?.id as string)).map((c) => c.id);
    expect(after).toEqual(before);
    expect(await container.repo.getChunk(before[0] as string)).not.toBeNull();
  });

  it("are UUID-shaped, differ per document and per repeated passage", () => {
    const a = stableChunkId("doc-a", "Same text.", 0);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(stableChunkId("doc-b", "Same text.", 0)).not.toBe(a);
    expect(stableChunkId("doc-a", "Same text.", 1)).not.toBe(a);
    expect(stableChunkId("doc-a", "Same text.", 0)).toBe(a);
  });
});
