import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorJson, json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { id } = await params;
  const { ingestion } = await getContainer();
  if (!(await ingestion.reindex(id))) return errorJson(404, "not_found", "Document not found.");
  return json({ ok: true }, { status: 202 });
}
