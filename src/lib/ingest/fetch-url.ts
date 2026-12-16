import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

export class UrlFetchError extends Error {}

export type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

export interface FetchUrlOptions {
  fetchImpl?: typeof fetch;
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

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

function inRange(ip: string, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/") as [string, string];
  const bits = Number(bitsText);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

const PRIVATE_V4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "224.0.0.0/4",
  "240.0.0.0/4",
];

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses. */
export function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) return PRIVATE_V4.some((cidr) => inRange(address, cidr));
  if (!net.isIPv6(address)) return true;
  const a = address.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return isPrivateAddress(mapped[1] as string);
  return (
    a === "::" ||
    a === "::1" ||
    a.startsWith("fc") ||
    a.startsWith("fd") ||
    /^fe[89ab]/.test(a) ||
    a.startsWith("ff")
  );
}

async function assertPublicHost(url: URL, lookup: LookupFn): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new UrlFetchError("Local addresses cannot be fetched.");
  }
  const addresses = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await lookup(host);
  if (!addresses.length) throw new UrlFetchError(`Could not resolve ${host}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UrlFetchError("The URL points to a private network address.");
  }
}

function filenameFor(url: URL, mime: string | null): string {
  const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  if (/\.(pdf|md|markdown|html?|txt|docx)$/i.test(last)) return last;
  const ext = mime === "application/pdf" ? ".pdf" : mime?.includes("markdown") ? ".md" : mime === "text/plain" ? ".txt" : ".html";
  return `${(last || url.hostname).replace(/[^\w.-]+/g, "-")}${ext}`;
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new UrlFetchError(`The page is larger than ${Math.round(maxBytes / 1e6)} MB.`);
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
 * credentials, every hop (including redirects) must resolve to a public address, and the body
 * is size-capped and type-checked.
 */
export async function fetchUrlDocument(rawUrl: string, options: FetchUrlOptions = {}): Promise<FetchedDocument> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const lookup: LookupFn = options.lookup ?? ((host) => dnsLookup(host, { all: true, verbatim: true }));
  const maxBytes = options.maxBytes ?? 10_000_000;
  const maxRedirects = options.maxRedirects ?? 3;

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UrlFetchError("That is not a valid URL.");
  }

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new UrlFetchError("Only http and https URLs are supported.");
    if (url.username || url.password) throw new UrlFetchError("URLs with credentials are not allowed.");
    if (!options.allowPrivate) await assertPublicHost(url, lookup);

    const response = await fetchImpl(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      headers: { "user-agent": "RagSupportChatbot/0.1 (+document ingestion)", accept: ALLOWED_TYPES.join(", ") },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new UrlFetchError(`Redirect without a Location header (HTTP ${response.status}).`);
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new UrlFetchError(`The server answered HTTP ${response.status}.`);

    const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? null;
    if (mime && !ALLOWED_TYPES.includes(mime)) throw new UrlFetchError(`Unsupported content type: ${mime}.`);
    const bytes = await readCapped(response, maxBytes);
    return { bytes, mime, filename: filenameFor(url, mime), finalUrl: url.toString() };
  }
  throw new UrlFetchError("Too many redirects.");
}
