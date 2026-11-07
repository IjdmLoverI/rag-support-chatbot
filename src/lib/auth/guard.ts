import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readCookie, SESSION_COOKIE, verifySessionToken, type SessionPayload } from "@/lib/auth/session";
import { getContainer } from "@/lib/container";
import { errorJson } from "@/lib/http/request";

/** For server components: redirects to the login page without a valid session. */
export async function requireAdminPage(): Promise<SessionPayload> {
  const { config, now } = await getContainer();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = verifySessionToken(token, config.sessionSecret, now().getTime());
  if (!session) redirect("/admin/login");
  return session;
}

export async function getAdminSession(): Promise<SessionPayload | null> {
  const { config, now } = await getContainer();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(token, config.sessionSecret, now().getTime());
}

/**
 * For admin API routes. Returns an error response, or null when the caller is a signed-in admin.
 * State-changing requests must also come from the app's own origin (CSRF defence on top of
 * the SameSite cookie).
 */
export async function adminApiGuard(request: Request): Promise<Response | null> {
  const { config, now } = await getContainer();
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!verifySessionToken(token, config.sessionSecret, now().getTime())) {
    return errorJson(401, "unauthorized", "Sign in to the admin first.");
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (origin && origin !== config.appOrigin) return errorJson(403, "bad_origin", "Cross-site request blocked.");
  }
  return null;
}
