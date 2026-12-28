import { EXAMPLE_ADMIN_PASSWORD, EXAMPLE_SESSION_SECRET, isLoopbackHost, type AppConfig } from "@/lib/config";

function hostOf(value: string): string | null {
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
}

/**
 * True when the admin still has the password or session secret printed in this repository and the
 * request did not come through localhost. APP_URL alone cannot tell: a tunnel or proxy in front of
 * a local instance leaves it on localhost. A public demo prints its password on purpose.
 */
export function publishedSecretsExposed(config: AppConfig, headers: Headers): boolean {
  if (config.PUBLIC_DEMO) return false;
  if (config.ADMIN_PASSWORD !== EXAMPLE_ADMIN_PASSWORD && config.SESSION_SECRET !== EXAMPLE_SESSION_SECRET) return false;
  return ["host", "x-forwarded-host", "origin"].some((name) =>
    (headers.get(name) ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean)
      .some((v) => !isLoopbackHost(hostOf(v) ?? "")),
  );
}
