import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";

export class UrlFetchError extends Error {}

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type LookupFn = (hostname: string) => Promise<ResolvedAddress[]>;

export interface TransportInit {
  headers: Record<string, string>;
  signal: AbortSignal;
  /** Vetted addresses to connect to, or null to let the system resolve the name (private hosts allowed). */
  addresses: ResolvedAddress[] | null;
}

/** Performs one GET without following redirects. */
export type Transport = (url: URL, init: TransportInit) => Promise<Response>;

export interface FetchUrlOptions {
  /** Test seam: replaces the network transport and therefore the address pinning. */
  fetchImpl?: typeof fetch;
  transport?: Transport;
  lookup?: LookupFn;
  allowPrivate?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
}

export interface FetchedDocument {
  bytes: Uint8Array;
  mime: string | null;
  filename: string;
  finalUrl: string;
}

const ALLOWED_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const BLOCKED = new net.BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  BLOCKED.addSubnet(subnet, prefix, "ipv4");
}
for (const [subnet, prefix] of [
  ["::", 96], // unspecified, loopback and IPv4-compatible
  ["::ffff:0:0:0", 96], // IPv4-translated
  ["64:ff9b::", 96], // NAT64, can reach any IPv4 address
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4, embeds an IPv4 address
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) {
  BLOCKED.addSubnet(subnet, prefix, "ipv6");
}

/** The eight 16-bit groups of a valid IPv6 address, in any notation (compressed, dotted tail). */
export function ipv6Groups(address: string): number[] {
  let text = address.toLowerCase();
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number) as [number, number, number, number];
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return groups.map((g) => Number.parseInt(g, 16));
}

/** The IPv4 address inside an IPv4-mapped IPv6 address (::ffff:a.b.c.d, also written ::ffff:7f00:1). */
export function mappedIpv4(address: string): string | null {
  const g = ipv6Groups(address);
  if (g.length !== 8 || g.slice(0, 5).some((x) => x !== 0) || g[5] !== 0xffff) return null;
  const hi = g[6] as number;
  const lo = g[7] as number;
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

/** True for loopback, private, link-local, CGNAT, reserved, multicast and IPv4-embedding addresses. */
export function isPrivateAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, "").split("%")[0] as string;
  if (net.isIPv4(ip)) return BLOCKED.check(ip, "ipv4");
  if (!net.isIPv6(ip)) return true;
  const mapped = mappedIpv4(ip);
  if (mapped) return isPrivateAddress(mapped);
  return BLOCKED.check(ip, "ipv6");
}

/** Resolves the host once and returns only addresses that passed the check. */
async function resolvePublic(url: URL, lookup: LookupFn): Promise<ResolvedAddress[]> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new UrlFetchError("Local addresses cannot be fetched.");
  }
  const family = net.isIP(host);
  const addresses = family ? [{ address: host, family }] : await lookup(host);
  if (!addresses.length) throw new UrlFetchError(`Could not resolve ${host}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UrlFetchError("The URL points to a private network address.");
  }
  return addresses;
}

/**
 * A `lookup` for the socket that answers with the addresses already vetted, so the name is not
 * resolved a second time (a rebinding DNS server cannot swap in a private address after the check).
 */
export function pinnedLookup(addresses: ResolvedAddress[]): net.LookupFunction {
  return (hostname, options, callback) => {
    const wanted = options.family === 4 || options.family === "IPv4" ? 4 : options.family === 6 || options.family === "IPv6" ? 6 : 0;
    const usable = wanted ? addresses.filter((a) => a.family === wanted) : addresses;
    const first = usable[0];
    if (!first) {
      const error: NodeJS.ErrnoException = new Error(`No vetted address for ${hostname}.`);
      error.code = "ENOTFOUND";
      callback(error, "", 0);
      return;
    }
    if (options.all) callback(null, usable);
    else callback(null, first.address, first.family);
  };
}

/** GET over node:http(s), connecting only to the given addresses. */
export const pinnedTransport: Transport = (url, init) =>
  new Promise<Response>((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const request = client.request(
      url,
      {
        method: "GET",
        headers: init.headers,
        signal: init.signal,
        agent: false,
        ...(init.addresses ? { lookup: pinnedLookup(init.addresses) } : {}),
      },
      (incoming) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(incoming.headers)) {
          if (Array.isArray(value)) for (const v of value) headers.append(key, v);
          else if (value !== undefined) headers.set(key, value);
        }
        const status = incoming.statusCode ?? 502;
        const noBody = status === 204 || status === 205 || status === 304 || status < 200;
        if (noBody) incoming.resume();
        const body = noBody ? null : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>);
        try {
          resolve(new Response(body, { status: Math.min(Math.max(status, 200), 599), headers }));
        } catch (error) {
          // Thrown in here it would reach nobody, and the import would wait for ever.
          reject(error);
        }
      },
    );
    request.on("error", reject);
    request.end();
  });

function fetchTransport(fetchImpl: typeof fetch): Transport {
  return (url, init) => fetchImpl(url, { redirect: "manual", signal: init.signal, headers: init.headers });
}

function filenameFor(url: URL, mime: string | null): string {
  const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  if (/\.(pdf|md|markdown|html?|txt|docx)$/i.test(last)) return last;
  const ext = mime === "application/pdf" ? ".pdf" : mime?.includes("markdown") ? ".md" : mime === "text/plain" ? ".txt" : ".html";
  return `${(last || url.hostname).replace(/[^\w.-]+/g, "-")}${ext}`;
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    await response.body?.cancel();
    throw new UrlFetchError(`The page is larger than ${Math.round(maxBytes / 1e6)} MB.`);
  }
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new UrlFetchError(`The page is larger than ${Math.round(maxBytes / 1e6)} MB.`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

/**
 * Fetches a help-centre page for ingestion with SSRF protection: http(s) only, no embedded
 * credentials, every hop (including redirects) must resolve to public addresses only, the
 * connection goes to exactly the addresses that were checked, and the body is size-capped and
 * type-checked.
 */
export async function fetchUrlDocument(rawUrl: string, options: FetchUrlOptions = {}): Promise<FetchedDocument> {
  const transport = options.transport ?? (options.fetchImpl ? fetchTransport(options.fetchImpl) : pinnedTransport);
  const lookup: LookupFn = options.lookup ?? ((host) => dnsLookup(host, { all: true, verbatim: true }));
  const maxBytes = options.maxBytes ?? 10_000_000;
  const maxRedirects = options.maxRedirects ?? 3;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15_000);

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UrlFetchError("That is not a valid URL.");
  }

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new UrlFetchError("Only http and https URLs are supported.");
    if (url.username || url.password) throw new UrlFetchError("URLs with credentials are not allowed.");
    const addresses = options.allowPrivate ? null : await resolvePublic(url, lookup);

    const response = await transport(url, {
      signal,
      addresses,
      headers: { "user-agent": "RagSupportChatbot/0.1 (+document ingestion)", accept: ALLOWED_TYPES.join(", ") },
    });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) throw new UrlFetchError(`Redirect without a Location header (HTTP ${response.status}).`);
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new UrlFetchError(`The server answered HTTP ${response.status}.`);
    }

    const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? null;
    if (mime && !ALLOWED_TYPES.includes(mime)) {
      await response.body?.cancel();
      throw new UrlFetchError(`Unsupported content type: ${mime}.`);
    }
    const bytes = await readCapped(response, maxBytes);
    return { bytes, mime, filename: filenameFor(url, mime), finalUrl: url.toString() };
  }
  throw new UrlFetchError("Too many redirects.");
}
