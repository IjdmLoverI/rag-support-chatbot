import net from "node:net";
import type { Container } from "@/lib/container";
import { decideCors, type CorsDecision } from "@/lib/http/cors";
import { ipv6Groups, mappedIpv4 } from "@/lib/ingest/fetch-url";

export interface ClientIpOptions {
  /** Reverse proxies in front of the app that each append the address they saw to X-Forwarded-For. */
  trustProxyHops: number;
  /** A header the platform's edge overwrites with the client address (cf-connecting-ip, fly-client-ip). */
  clientIpHeader?: string;
}

/** Shared rate-limit key for requests whose sender cannot be told apart. */
export const UNTRUSTED_CLIENT = "untrusted-client";

/** One home connection owns a whole IPv6 /64, so its addresses count as one visitor. */
function visitorAddress(address: string): string {
  if (!net.isIPv6(address)) return address;
  return mappedIpv4(address) ?? `${ipv6Groups(address).slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}

/**
 * The address rate limits are keyed on. Route handlers never see the socket, and `next start`
 * passes a client's own X-Forwarded-For through unchanged (it only fills the header when it is
 * missing), so the header is believed only as far as trusted proxies wrote it: behind N proxies
 * that append, the entry N places from the right is the address the outermost proxy saw.
 * Without a proxy or platform header every request shares one bucket, so spoofing a header
 * never buys a fresh limit.
 */
export function clientIp(request: Request, options: ClientIpOptions): string {
  if (options.clientIpHeader) {
    const value = request.headers.get(options.clientIpHeader)?.split(",")[0]?.trim();
    return value ? visitorAddress(value) : UNTRUSTED_CLIENT;
  }
  if (options.trustProxyHops < 1) return UNTRUSTED_CLIENT;
  const hops = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  // Fewer entries than proxies means the request skipped one of them.
  return visitorAddress(hops[hops.length - options.trustProxyHops] ?? UNTRUSTED_CLIENT);
}

export function json(body: unknown, init: ResponseInit & { headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...init.headers },
  });
}

export function errorJson(status: number, error: string, message: string, headers: Record<string, string> = {}) {
  return json({ error, message }, { status, headers });
}

/**
 * True when the browser says the request comes from this app itself: from APP_URL, or from the
 * address the visitor opened (localhost and 127.0.0.1 reach the same server). Requests without an
 * Origin header are not cross-site browser requests.
 */
export function isOwnOrigin(request: Request, appOrigin: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === appOrigin) return true;
  const host = request.headers.get("host");
  return host !== null && (origin === `http://${host}` || origin === `https://${host}`);
}

/**
 * CORS for widget endpoints: the global env allowlist plus the bot's own allowlist. Preflights
 * carry no body, so they check against every bot (`anyBot`); the real request then checks its bot.
 */
export async function widgetCors(
  request: Request,
  container: Container,
  botId: string | null,
  anyBot = false,
): Promise<CorsDecision> {
  if (isOwnOrigin(request, container.config.appOrigin)) {
    return { allowed: true, headers: { Vary: "Origin" }, origin: request.headers.get("origin") };
  }
  const bots = anyBot
    ? await container.repo.listBots()
    : botId
      ? [await container.repo.getBot(botId)].filter((b) => b !== null)
      : [];
  const allowlist = [...container.config.WIDGET_ALLOWED_ORIGINS, ...bots.flatMap((b) => b.allowedOrigins)];
  return decideCors(request.headers.get("origin"), container.config.appOrigin, allowlist);
}

export function preflight(cors: CorsDecision): Response {
  if (!cors.allowed) return new Response(null, { status: 403, headers: cors.headers });
  return new Response(null, { status: 204, headers: cors.headers });
}

export class BodyTooLargeError extends RangeError {
  constructor(readonly maxBytes: number) {
    super(`Request body is larger than ${maxBytes} bytes.`);
  }
}

/**
 * Reads a request body up to `maxBytes`, refusing a larger declared Content-Length up front and
 * cancelling the upload as soon as a chunked body passes the cap, so an oversized request never
 * sits in memory whole.
 */
export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await request.body?.cancel().catch(() => undefined);
    throw new BodyTooLargeError(maxBytes);
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError(maxBytes);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export async function readJson(request: Request, maxBytes = 32_000): Promise<unknown> {
  const text = new TextDecoder().decode(await readBody(request, maxBytes));
  try {
    return JSON.parse(text);
  } catch {
    throw new SyntaxError("Request body is not valid JSON.");
  }
}

/** 413 for an oversized body, otherwise 400 with `message`. */
export function badBody(error: unknown, message: string, headers: Record<string, string> = {}): Response {
  if (error instanceof BodyTooLargeError) return errorJson(413, "payload_too_large", "The request is too large.", headers);
  return errorJson(400, "bad_request", message, headers);
}
