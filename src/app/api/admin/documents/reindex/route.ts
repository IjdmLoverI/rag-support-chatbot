import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { ingestion } = await getContainer();
  return json({ queued: await ingestion.reindexAll() }, { status: 202 });
}
