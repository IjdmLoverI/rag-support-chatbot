import { adminApiGuard } from "@/lib/auth/guard";
import { clearedSessionCookie } from "@/lib/auth/session";
import { getContainer } from "@/lib/container";
import { json } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sign-out moves the session epoch, so the cookie stops working everywhere, including any copy
 * of it. That signs out every admin session, which is the point after a suspected leak. On a
 * public demo the guard refuses writes, so there it only clears this visitor's cookie.
 */
export async function POST(request: Request) {
  const denied = await adminApiGuard(request);
  if (!denied) {
    const { repo, logger } = await getContainer();
    await repo.bumpSessionEpoch();
    logger.info("admin.logout");
  }
  return json({ ok: true }, { headers: { "set-cookie": clearedSessionCookie() } });
}
