import type { Container } from "@/lib/container";
import { decideCors, type CorsDecision } from "@/lib/http/cors";

export interface ClientIpOptions {
  /** Reverse proxies in front of the app that each append the address they saw to X-Forwarded-For. */
  trustProxyHops: number;
  /** A header the platform's edge overwrites with the client address (cf-connecting-ip, fly-client-ip). */
  clientIpHeader?: string;
}

/** Shared rate-limit key for requests whose sender cannot be told apart. */
export const UNTRUSTED_CLIENT = "untrusted-client";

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
    return value || UNTRUSTED_CLIENT;
  }
  if (options.trustProxyHops < 1) return UNTRUSTED_CLIENT;
  const hops = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  // Fewer entries than proxies means the request skipped one of them.
  return hops[hops.length - options.trustProxyHops] ?? UNTRUSTED_CLIENT;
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
 * CORS for widget endpoints: the global env allowlist plus the bot's own allowlist. Preflights
 * carry no body, so they check against every bot (`anyBot`); the real request then checks its bot.
 */
export async function widgetCors(
  request: Request,
  container: Container,
  botId: string | null,
  anyBot = false,
): Promise<CorsDecision> {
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

export async function readJson(request: Request, maxBytes = 32_000): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) throw new RangeError("Request body too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new SyntaxError("Request body is not valid JSON.");
  }
}
