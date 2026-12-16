import type { Container } from "@/lib/container";
import { decideCors, type CorsDecision } from "@/lib/http/cors";

/**
 * Route handlers do not see the socket, but the Node server appends the socket address to
 * X-Forwarded-For. Without a trusted proxy only that last hop is believed, so a client cannot
 * dodge the rate limit by sending its own header. Behind a proxy that sets the header
 * (TRUST_PROXY=true) the first entry is the real client.
 */
export function clientIp(request: Request, trustProxy: boolean): string {
  const hops = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  if (trustProxy) return hops[0] ?? request.headers.get("x-real-ip")?.trim() ?? "unknown";
  return hops[hops.length - 1] ?? "unknown";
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
