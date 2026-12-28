import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkSession, readCookie, SESSION_COOKIE, sessionVersion, type SessionPayload } from "@/lib/auth/session";
import { publishedSecretsExposed } from "@/lib/auth/demo-secrets";
import { getContainer, type Container } from "@/lib/container";
import { hideVisitorText } from "@/lib/demo/privacy";
import { errorJson, isOwnOrigin } from "@/lib/http/request";

/**
 * The version every valid admin session must carry. It changes when the admin signs out (the
 * epoch moves) and when ADMIN_EMAIL or ADMIN_PASSWORD change, which ends older sessions.
 */
export async function currentSessionVersion(container: Container): Promise<string | null> {
  const { config, repo } = container;
  if (!config.ADMIN_EMAIL || !config.ADMIN_PASSWORD) return null;
  const epoch = await repo.getSessionEpoch();
  return sessionVersion(config.sessionSecret, { email: config.ADMIN_EMAIL, password: config.ADMIN_PASSWORD }, epoch);
}

async function sessionFor(token: string | null | undefined, container: Container, from: Headers): Promise<SessionPayload | null> {
  if (publishedSecretsExposed(container.config, from)) return null;
  const version = await currentSessionVersion(container);
  if (!version || !container.config.ADMIN_EMAIL) return null;
  return checkSession(token, {
    secret: container.config.sessionSecret,
    nowMs: container.now().getTime(),
    email: container.config.ADMIN_EMAIL,
    version,
  });
}

/**
 * Session check for server components, memoised per request. Every admin page calls it (through
 * `adminPageContainer`) instead of trusting the layout: a client can ask Next to render only the
 * page segment of a route, and then the layout never runs.
 */
export const requireAdminPage = cache(async (): Promise<SessionPayload> => {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return session;
});

/** The container for an admin page, handed out only after the session check passed. On a public demo it hides what visitors typed. */
export async function adminPageContainer(): Promise<Container> {
  await requireAdminPage();
  const container = await getContainer();
  return container.config.PUBLIC_DEMO ? { ...container, repo: hideVisitorText(container.repo) } : container;
}

export async function getAdminSession(): Promise<SessionPayload | null> {
  const container = await getContainer();
  return sessionFor((await cookies()).get(SESSION_COOKIE)?.value, container, await headers());
}

/** The signed-in admin behind an API request, or null. */
export async function apiSession(request: Request): Promise<SessionPayload | null> {
  return sessionFor(readCookie(request.headers.get("cookie"), SESSION_COOKIE), await getContainer(), request.headers);
}

/**
 * For admin API routes. Returns an error response, or null when the caller is a signed-in admin.
 * State-changing requests must also come from the app's own origin (CSRF defence on top of
 * the SameSite cookie). On a public demo the admin is for looking only.
 */
export async function adminApiGuard(request: Request): Promise<Response | null> {
  const { config } = await getContainer();
  if (!(await apiSession(request))) return errorJson(401, "unauthorized", "Sign in to the admin first.");
  if (request.method !== "GET" && request.method !== "HEAD") {
    if (!isOwnOrigin(request, config.appOrigin)) return errorJson(403, "bad_origin", "Cross-site request blocked.");
    if (config.PUBLIC_DEMO) {
      return errorJson(403, "read_only", "This public demo is read-only. Run the project on your computer to try this: docker compose up");
    }
  }
  return null;
}
