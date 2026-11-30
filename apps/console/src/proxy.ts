import { type NextRequest, NextResponse } from "next/server";

/**
 * Fast auth redirect for the console app (Next.js 16 `proxy.ts` convention).
 *
 * Lives in `src/` on purpose: when an app uses a `src/` directory, Next.js
 * only loads `src/proxy.ts`. The previous file at the app root was silently
 * ignored.
 *
 * This is an optimistic, cookie-presence check only — no API round-trip on
 * every navigation. The authoritative checks are the server layouts
 * (`lib/session.ts`), which validate the session with the API, and the API's
 * own guards. Because the browser reaches the API through this app's `/api`
 * rewrite, the session cookie is first-party here, so "no cookie" really does
 * mean "signed out".
 */
const SESSION_COOKIE_NAMES = ["fc.session_token", "__Secure-fc.session_token"] as const;

function hasSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIE_NAMES.some((name) => Boolean(request.cookies.get(name)?.value));
}

export function proxy(request: NextRequest): NextResponse {
  if (hasSessionCookie(request)) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  const callbackUrl = request.nextUrl.pathname + request.nextUrl.search;
  if (callbackUrl !== "/") url.searchParams.set("callbackUrl", callbackUrl);
  return NextResponse.redirect(url);
}

export const config = {
  /**
   * Everything except the public auth routes, the `/api` rewrite, Next.js
   * internals and static files. Matcher values must be static constants.
   */
  matcher: [
    "/((?!login|signup|forgot-password|reset-password|api/|_next/static|_next/image|favicon.ico|.*\\.[^/]+$).*)",
  ],
};
