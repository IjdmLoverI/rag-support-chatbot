import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "ragbot_admin";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

export interface SessionPayload {
  sub: string;
  exp: number;
  /** Session version: changes on sign-out and whenever the admin email or password changes. */
  v: string;
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  // Hash first so the comparison is constant-time even when lengths differ.
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Keyed with the session secret, so the version inside a (readable) cookie reveals nothing about
 * the password. Bumping `epoch` ends every session issued before it.
 */
export function sessionVersion(secret: string, credentials: { email: string; password: string }, epoch: number): string {
  return createHmac("sha256", secret)
    .update([credentials.email.trim().toLowerCase(), credentials.password, String(epoch)].join("\u0000"))
    .digest("base64url")
    .slice(0, 22);
}

export function createSessionToken(email: string, secret: string, nowMs: number, version: string): string {
  const payload: SessionPayload = { sub: email, exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS, v: version };
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

/** Signature and expiry only; `checkSession` adds the account and version checks. */
export function verifySessionToken(token: string | undefined | null, secret: string, nowMs: number): SessionPayload | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature || !safeEqual(signature, sign(body, secret))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (typeof payload.sub !== "string" || typeof payload.exp !== "number" || typeof payload.v !== "string") return null;
    if (payload.exp * 1000 <= nowMs) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Valid while signed, unexpired, issued to the configured admin and of the current version. */
export function checkSession(
  token: string | undefined | null,
  expected: { secret: string; nowMs: number; email: string; version: string },
): SessionPayload | null {
  const payload = verifySessionToken(token, expected.secret, expected.nowMs);
  if (!payload) return null;
  if (!safeEqual(payload.sub.trim().toLowerCase(), expected.email.trim().toLowerCase())) return null;
  if (!safeEqual(payload.v, expected.version)) return null;
  return payload;
}

export function checkCredentials(
  email: string,
  password: string,
  expected: { email?: string; password?: string },
): boolean {
  if (!expected.email || !expected.password) return false;
  const emailOk = safeEqual(email.trim().toLowerCase(), expected.email.trim().toLowerCase());
  const passwordOk = safeEqual(password, expected.password);
  return emailOk && passwordOk;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function sessionCookie(token: string, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
