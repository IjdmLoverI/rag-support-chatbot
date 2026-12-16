export interface CorsDecision {
  allowed: boolean;
  /** Headers to add to the response (empty for same-origin and server-to-server calls). */
  headers: Record<string, string>;
  origin: string | null;
}

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * The widget calls the API from customers' sites, so cross-origin requests are allowed only for
 * origins on the bot's allowlist (plus the app's own origin). Requests without an Origin header
 * (curl, server-side code) are not browser cross-origin requests and pass through.
 */
export function decideCors(requestOrigin: string | null, appOrigin: string, allowlist: string[]): CorsDecision {
  if (!requestOrigin) return { allowed: true, headers: {}, origin: null };
  const origin = normalizeOrigin(requestOrigin);
  if (!origin) return { allowed: false, headers: { Vary: "Origin" }, origin: requestOrigin };
  if (origin === appOrigin) return { allowed: true, headers: { Vary: "Origin" }, origin };
  const allowed = allowlist.some((entry) => entry === "*" || normalizeOrigin(entry) === origin);
  if (!allowed) return { allowed: false, headers: { Vary: "Origin" }, origin };
  return {
    allowed: true,
    origin,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  };
}
