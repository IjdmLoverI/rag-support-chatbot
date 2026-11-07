import { getContainer } from "@/lib/container";
import { json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const container = await getContainer();
  const documents = await container.repo.listDocuments();
  return json({
    ok: true,
    provider: container.provider.id,
    embedder: container.embedder.status(),
    documents: documents.length,
    ready: documents.filter((d) => d.status === "ready").length,
  });
}
