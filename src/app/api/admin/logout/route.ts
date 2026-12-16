import { clearedSessionCookie } from "@/lib/auth/session";
import { json } from "@/lib/http/request";

export const runtime = "nodejs";

export async function POST() {
  return json({ ok: true }, { headers: { "set-cookie": clearedSessionCookie() } });
}
