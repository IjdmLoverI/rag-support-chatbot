import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorJson, json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { id } = await params;
  const { repo } = await getContainer();
  const document = await repo.getDocument(id);
  if (!document) return errorJson(404, "not_found", "Document not found.");
  const chunks = (await repo.listChunks(id)).map(({ embedding, ...rest }) => ({
    ...rest,
    dimensions: embedding?.length ?? 0,
  }));
  return json({ document, chunks });
}

export async function DELETE(request: Request, { params }: Context) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { id } = await params;
  const { repo, ingestion, logger } = await getContainer();
  if (!(await repo.getDocument(id))) return errorJson(404, "not_found", "Document not found.");
  await ingestion.remove(id);
  logger.info("admin.document_deleted", { documentId: id });
  return json({ ok: true });
}
