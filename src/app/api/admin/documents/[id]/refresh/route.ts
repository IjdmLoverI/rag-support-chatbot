import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorMessage } from "@/lib/guard/logger";
import { errorJson, json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Re-fetches a URL document from its source, then re-indexes it. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { id } = await params;
  const { repo, ingestion } = await getContainer();
  const doc = await repo.getDocument(id);
  if (!doc) return errorJson(404, "not_found", "Document not found.");
  if (!doc.url) return errorJson(400, "not_a_url", "Only documents added from a URL can be refreshed.");
  try {
    return json({ ok: true, document: await ingestion.refreshUrl(id) }, { status: 202 });
  } catch (error) {
    return errorJson(422, "fetch_failed", errorMessage(error));
  }
}
