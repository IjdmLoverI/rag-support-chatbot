import { adminApiGuard } from "@/lib/auth/guard";
import { passesGate } from "@/lib/chat/service";
import { getContainer } from "@/lib/container";
import { errorJson, json } from "@/lib/http/request";
import type { RetrievalMode, RetrievalResult } from "@/lib/search/retriever";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `wouldAnswer`: whether the configured answerer would get the question, or a person. */
export type PlaygroundResult = RetrievalResult & { wouldAnswer: boolean };

/** Retrieval playground: shows what the bot would read for a query, with per-retriever ranks. */
export async function GET(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return errorJson(400, "bad_request", "Pass a query in ?q=");
  const modeParam = url.searchParams.get("mode");
  const mode: RetrievalMode = modeParam === "bm25" || modeParam === "vector" ? modeParam : "hybrid";
  const { config, limits, clientKey, provider, retriever } = await getContainer();
  // On a public demo everybody is an admin, and each search computes an embedding.
  if (config.PUBLIC_DEMO) {
    const limit = limits.chat.check(`search:${clientKey(request)}`);
    if (!limit.allowed) {
      return errorJson(429, "rate_limited", "Too many searches. Please wait a moment.", { "Retry-After": String(limit.retryAfterSeconds) });
    }
  }
  const result = await retriever.search(q.slice(0, 500), { limit: 8, mode });
  return json({ ...result, wouldAnswer: passesGate(provider, result.confidence) } satisfies PlaygroundResult);
}
