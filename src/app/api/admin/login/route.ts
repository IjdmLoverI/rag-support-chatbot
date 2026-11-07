import { z } from "zod";
import { currentSessionVersion } from "@/lib/auth/guard";
import { checkCredentials, createSessionToken, sessionCookie } from "@/lib/auth/session";
import { getContainer } from "@/lib/container";
import { badBody, errorJson, json, readJson } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().max(200), password: z.string().max(200) });

export async function POST(request: Request) {
  const container = await getContainer();
  const { config, limits, logger, now } = container;

  const origin = request.headers.get("origin");
  if (origin && origin !== config.appOrigin) return errorJson(403, "bad_origin", "Cross-site request blocked.");

  const limit = limits.login.check(`login:${container.clientKey(request)}`);
  const failures = limits.loginFailures.peek("all");
  if (!limit.allowed || !failures.allowed) {
    return errorJson(429, "rate_limited", "Too many sign-in attempts. Try again later.", {
      "Retry-After": String(Math.max(limit.retryAfterSeconds, failures.retryAfterSeconds)),
    });
  }

  if (!config.ADMIN_EMAIL || !config.ADMIN_PASSWORD) {
    return errorJson(503, "not_configured", "Set ADMIN_EMAIL and ADMIN_PASSWORD in the environment first.");
  }

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await readJson(request));
  } catch (error) {
    return badBody(error, "Expected { email, password }.");
  }

  if (!checkCredentials(body.email, body.password, { email: config.ADMIN_EMAIL, password: config.ADMIN_PASSWORD })) {
    limits.loginFailures.record("all");
    logger.warn("admin.login_failed", { email: body.email });
    return errorJson(401, "invalid_credentials", "Email or password is incorrect.");
  }

  const version = (await currentSessionVersion(container)) as string;
  const token = createSessionToken(config.ADMIN_EMAIL, config.sessionSecret, now().getTime(), version);
  logger.info("admin.login", { email: config.ADMIN_EMAIL });
  return json({ ok: true }, { headers: { "set-cookie": sessionCookie(token, config.appOrigin.startsWith("https:")) } });
}
