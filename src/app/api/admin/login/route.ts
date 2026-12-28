import { z } from "zod";
import { publishedSecretsExposed } from "@/lib/auth/demo-secrets";
import { currentSessionVersion } from "@/lib/auth/guard";
import { checkCredentials, createSessionToken, sessionCookie } from "@/lib/auth/session";
import { EXAMPLE_ADMIN_PASSWORD } from "@/lib/config";
import { getContainer } from "@/lib/container";
import { badBody, errorJson, isOwnOrigin, json, readJson } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().max(200), password: z.string().max(200) });

export async function POST(request: Request) {
  const container = await getContainer();
  const { config, limits, logger, now } = container;

  if (!isOwnOrigin(request, config.appOrigin)) return errorJson(403, "bad_origin", "Cross-site request blocked.");

  if (publishedSecretsExposed(config, request.headers)) {
    return errorJson(
      403,
      "demo_credentials",
      "The demo password and session secret work on localhost only. Set your own ADMIN_PASSWORD and SESSION_SECRET and restart the server.",
    );
  }

  // A public demo prints its password on the sign-in page: there is nothing to guess, and a
  // limit would only let one visitor lock the others out.
  if (!(config.PUBLIC_DEMO && config.ADMIN_PASSWORD === EXAMPLE_ADMIN_PASSWORD)) {
    const limit = limits.login.check(`login:${container.clientKey(request)}`);
    const failures = limits.loginFailures.peek("all");
    if (!limit.allowed || !failures.allowed) {
      return errorJson(429, "rate_limited", "Too many sign-in attempts. Try again later.", {
        "Retry-After": String(Math.max(limit.retryAfterSeconds, failures.retryAfterSeconds)),
      });
    }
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
