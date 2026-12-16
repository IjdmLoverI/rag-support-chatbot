import { describe, expect, it, vi } from "vitest";
import { fetchUrlDocument, isPrivateAddress, UrlFetchError, type LookupFn } from "@/lib/ingest/fetch-url";

const publicLookup: LookupFn = async () => [{ address: "93.184.216.34", family: 4 }];

function htmlResponse(body: string, init: ResponseInit = {}) {
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });
}

describe("isPrivateAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"])(
    "blocks %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );

  it.each(["93.184.216.34", "8.8.8.8", "2606:4700::6810:85e5"])("allows %s", (ip) => expect(isPrivateAddress(ip)).toBe(false));
});

describe("fetchUrlDocument", () => {
  it("fetches a public HTML page and names the file after the path", async () => {
    const fetchImpl = vi.fn(async () => htmlResponse("<h1>Returns</h1>"));
    const doc = await fetchUrlDocument("https://help.example.com/returns", { fetchImpl, lookup: publicLookup });
    expect(new TextDecoder().decode(doc.bytes)).toBe("<h1>Returns</h1>");
    expect(doc.mime).toBe("text/html");
    expect(doc.filename).toBe("returns.html");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("refuses private, loopback and metadata addresses before any request", async () => {
    const fetchImpl = vi.fn();
    await expect(fetchUrlDocument("http://localhost:3201/admin", { fetchImpl })).rejects.toThrow(UrlFetchError);
    await expect(fetchUrlDocument("http://169.254.169.254/latest/meta-data", { fetchImpl })).rejects.toThrow(/private/);
    await expect(
      fetchUrlDocument("https://intranet.example.com", { fetchImpl, lookup: async () => [{ address: "10.0.0.5", family: 4 }] }),
    ).rejects.toThrow(/private/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("re-checks every redirect hop", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } }));
    await expect(fetchUrlDocument("https://help.example.com/a", { fetchImpl, lookup: publicLookup })).rejects.toThrow(/Local|private/);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("follows a public redirect", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "/new-returns" } }))
      .mockResolvedValueOnce(htmlResponse("<p>moved</p>"));
    const doc = await fetchUrlDocument("https://help.example.com/returns", { fetchImpl, lookup: publicLookup });
    expect(doc.finalUrl).toBe("https://help.example.com/new-returns");
  });

  it("rejects other schemes, credentials, bad types and oversized bodies", async () => {
    const opts = { lookup: publicLookup };
    await expect(fetchUrlDocument("file:///etc/passwd", opts)).rejects.toThrow(/http/);
    await expect(fetchUrlDocument("https://user:pw@help.example.com", opts)).rejects.toThrow(/credentials/);
    await expect(
      fetchUrlDocument("https://help.example.com/img", { ...opts, fetchImpl: async () => new Response("x", { headers: { "content-type": "image/png" } }) }),
    ).rejects.toThrow(/content type/);
    await expect(
      fetchUrlDocument("https://help.example.com/big", { ...opts, maxBytes: 10, fetchImpl: async () => htmlResponse("x".repeat(100)) }),
    ).rejects.toThrow(/larger/);
  });

  it("reports HTTP errors", async () => {
    await expect(
      fetchUrlDocument("https://help.example.com/missing", { lookup: publicLookup, fetchImpl: async () => new Response("no", { status: 404 }) }),
    ).rejects.toThrow(/404/);
  });

  it("allows private hosts only when explicitly enabled", async () => {
    const doc = await fetchUrlDocument("http://localhost:3211/help.html", { allowPrivate: true, fetchImpl: async () => htmlResponse("<p>ok</p>") });
    expect(doc.filename).toBe("help.html");
  });
});
