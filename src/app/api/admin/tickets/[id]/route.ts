import { z } from "zod";
import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorJson, json, readJson } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ status: z.enum(["open", "closed"]) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { id } = await params;
  const { repo, now } = await getContainer();
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await readJson(request));
  } catch {
    return errorJson(400, "bad_request", "Expected { status: 'open' | 'closed' }.");
  }
  if (!(await repo.getTicket(id))) return errorJson(404, "not_found", "Ticket not found.");
  await repo.setTicketStatus(id, body.status, now().toISOString());
  return json({ ok: true, ticket: await repo.getTicket(id) });
}
