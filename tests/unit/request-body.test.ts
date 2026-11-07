import { describe, expect, it } from "vitest";
import { BodyTooLargeError, readBody, readJson } from "@/lib/http/request";

/** A chunked body (no Content-Length) that counts how much of it was ever read. */
function streamingRequest(chunk: Uint8Array, chunks: number) {
  let pulled = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= chunks) return controller.close();
      pulled++;
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = new Request("http://localhost/api/chat", { method: "POST", body, duplex: "half" } as RequestInit);
  return { request, pulled: () => pulled, cancelled: () => cancelled };
}

describe("request body caps", () => {
  it("stops reading a chunked body as soon as it passes the cap", async () => {
    const upload = streamingRequest(new Uint8Array(16 * 1024), 10_000); // would be 160 MB
    await expect(readJson(upload.request, 32_000)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(upload.pulled()).toBeLessThanOrEqual(4);
    expect(upload.cancelled()).toBe(true);
  });

  it("refuses a declared Content-Length above the cap without reading", async () => {
    const upload = streamingRequest(new Uint8Array(1024), 1000);
    const headers = new Headers({ "content-length": String(500_000_000) });
    const request = new Request(upload.request, { headers, duplex: "half" } as RequestInit);
    await expect(readBody(request, 32_000)).rejects.toBeInstanceOf(BodyTooLargeError);
    // Only the stream's own read-ahead, never the body.
    expect(upload.pulled()).toBeLessThanOrEqual(4);
  });

  it("reads bodies within the cap and still rejects bad JSON", async () => {
    const ok = new Request("http://localhost", { method: "POST", body: JSON.stringify({ message: "hi" }) });
    expect(await readJson(ok)).toEqual({ message: "hi" });
    const bad = new Request("http://localhost", { method: "POST", body: "{not json" });
    await expect(readJson(bad)).rejects.toBeInstanceOf(SyntaxError);
  });
});
