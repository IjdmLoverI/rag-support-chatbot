import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

/**
 * First gate for the admin pages: no valid session cookie, no admin render at all (RSC requests
 * included). Each page still checks the session itself, so this is defence in depth, not the
 * only check. Without SESSION_SECRET the secret is generated inside the app process, so only the
 * cookie's presence can be checked here.
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/admin/login") return NextResponse.next();
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const secret = process.env.SESSION_SECRET?.trim();
  const valid = Boolean(token) && (!secret || verifySessionToken(token, secret, Date.now()) !== null);
  if (valid) return NextResponse.next();
  const login = request.nextUrl.clone();
  login.pathname = "/admin/login";
  login.search = "";
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
