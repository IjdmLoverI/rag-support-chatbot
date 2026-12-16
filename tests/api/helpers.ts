import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { SseParser } from "@/lib/http/sse";
import { TEST_ENV } from "../support/container";

export const APP = "http://localhost:3201";
export const CUSTOMER = "http://localhost:3211";

export function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${APP}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export async function readEvents(response: Response): Promise<{ event: string; data: Record<string, unknown> }[]> {
  const parser = new SseParser();
  const events = parser.push(await response.text());
  return events.map((e) => ({ event: e.event, data: JSON.parse(e.data) as Record<string, unknown> }));
}

export function adminCookie(): string {
  return `${SESSION_COOKIE}=${createSessionToken(TEST_ENV.ADMIN_EMAIL, TEST_ENV.SESSION_SECRET, Date.now())}`;
}

export function adminRequest(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("cookie", adminCookie());
  headers.set("origin", APP);
  return new Request(`${APP}${path}`, { ...init, headers });
}

export const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });
