import path from "node:path";
import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Loads the bundled fictional Kitebird help centre, for demos and first-run setup. */
export async function POST(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { ingestion } = await getContainer();
  const results = await ingestion.importFolder(path.join(process.cwd(), "samples", "help-centre"));
  return json(
    { added: results.filter((r) => !r.duplicate).length, skipped: results.filter((r) => r.duplicate).length },
    { status: 202 },
  );
}
