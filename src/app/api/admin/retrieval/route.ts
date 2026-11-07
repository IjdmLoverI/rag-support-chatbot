import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorJson, json } from "@/lib/http/request";
import type { RetrievalMode } from "@/lib/search/retriever";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Retrieval playground: shows what the bot would read for a query, with per-retriever ranks. */
export async function GET(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return errorJson(400, "bad_request", "Pass a query in ?q=");
  const modeParam = url.searchParams.get("mode");
  const mode: RetrievalMode = modeParam === "bm25" || modeParam === "vector" ? modeParam : "hybrid";
  const { retriever } = await getContainer();
  const result = await retriever.search(q.slice(0, 500), { limit: 8, mode });
  return json(result);
}
