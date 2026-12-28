import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fetchUrlDocument,
  isPrivateAddress,
  pinnedLookup,
  pinnedTransport,
  UrlFetchError,
  type LookupFn,
  type Transport,
} from "@/lib/ingest/fetch-url";

const publicLookup: LookupFn = async () => [{ address: "93.184.216.34", family: 4 }];

function htmlResponse(body: string, init: ResponseInit = {}) {
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });
}

describe("a page that answers 205", () => {
  it("does not leave the import waiting", async () => {
    const server = createServer((_req, res) => res.writeHead(205).end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      const response = await pinnedTransport(url, { headers: {}, signal: AbortSignal.timeout(2000), addresses: null });
      expect(response.status).toBe(205);
    } finally {
      server.close();
    }
  }, 5000);
});

describe("isPrivateAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "fe80::1%eth0", "::ffff:10.0.0.1"])(
    "blocks %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );

  // The URL parser writes [::ffff:127.0.0.1] as [::ffff:7f00:1], so the hex form is what arrives.
  it.each([
    ["::ffff:7f00:1", "IPv4-mapped loopback, hex form"],
    ["::ffff:a9fe:a9fe", "IPv4-mapped cloud metadata, hex form"],
    ["0:0:0:0:0:ffff:c0a8:0101", "IPv4-mapped 192.168.1.1, uncompressed"],
    ["[::ffff:7f00:1]", "bracketed URL host"],
    ["::7f00:1", "IPv4-compatible"],
    ["64:ff9b::a9fe:a9fe", "NAT64"],
    ["2002:7f00:1::1", "6to4"],
    ["2001:0:4136:e378::1", "Teredo"],
    ["fec0::1", "site-local"],
    ["ff02::1", "multicast"],
  ])("blocks %s (%s)", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each(["93.184.216.34", "8.8.8.8", "2606:4700::6810:85e5", "::ffff:808:808"])("allows %s", (ip) => expect(isPrivateAddress(ip)).toBe(false));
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

  it("refuses IPv4-mapped IPv6 literals in any notation", async () => {
    const fetchImpl = vi.fn();
    for (const url of ["http://[::ffff:127.0.0.1]:3211/a.txt", "http://[::ffff:169.254.169.254]/latest/meta-data", "http://[::ffff:a9fe:a9fe]/latest/meta-data"]) {
      await expect(fetchUrlDocument(url, { fetchImpl }), url).rejects.toThrow(/private/);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a redirect to a mapped metadata address", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://[::ffff:a9fe:a9fe]/latest/meta-data/iam" } }));
    await expect(fetchUrlDocument("https://help.example.com/a", { fetchImpl, lookup: publicLookup })).rejects.toThrow(/private/);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("resolves once per hop and connects only to the vetted addresses", async () => {
    // A rebinding DNS server: public on the first answer, loopback afterwards.
    let answers = 0;
    const lookup: LookupFn = async () => [{ address: answers++ === 0 ? "93.184.216.34" : "127.0.0.1", family: 4 }];
    const transport = vi.fn<Transport>(async () => htmlResponse("<p>ok</p>"));
    await fetchUrlDocument("https://rebind.example/page", { lookup, transport });
    expect(answers).toBe(1);
    expect(transport.mock.calls[0]?.[1].addresses).toEqual([{ address: "93.184.216.34", family: 4 }]);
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

describe("pinned connections", () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("served from the pinned address");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("answers the socket's lookup from the vetted list, honouring family and all", () => {
    const lookup = pinnedLookup([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:4700::6810:85e5", family: 6 },
    ]);
    const calls: unknown[][] = [];
    lookup("help.example.com", { all: true }, (...args) => calls.push(args));
    lookup("help.example.com", { family: 6 }, (...args) => calls.push(args));
    lookup("help.example.com", { family: 4, all: false }, (...args) => calls.push(args));
    expect(calls[0]).toEqual([null, [{ address: "93.184.216.34", family: 4 }, { address: "2606:4700::6810:85e5", family: 6 }]]);
    expect(calls[1]).toEqual([null, "2606:4700::6810:85e5", 6]);
    expect(calls[2]).toEqual([null, "93.184.216.34", 4]);
  });

  it("connects to the pinned address without resolving the name again", async () => {
    // .invalid never resolves, so the body can only come through the pinned address.
    const response = await pinnedTransport(new URL(`http://never-resolves.invalid:${port}/a.txt`), {
      headers: {},
      signal: AbortSignal.timeout(5000),
      addresses: [{ address: "127.0.0.1", family: 4 }],
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("served from the pinned address");
  });
});
