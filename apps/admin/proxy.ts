import { type NextRequest, NextResponse } from "next/server";

/**
 * Auth boundary for the admin app.
 *
 * ## Why this file is named `proxy.ts`
 *
 * Next.js 16 renamed the `middleware.ts` file convention to `proxy.ts` and the
 * exported handler from `middleware` to `proxy`. The old filename still
 * *compiles* and TypeScript stays quiet — it is simply never loaded. The
 * previous `middleware.ts` in this app therefore did nothing at all, which is
 * why unauthenticated visitors could browse the dashboard freely.
 *
 * See https://nextjs.org/docs/app/api-reference/file-conventions/proxy
 *
 * ## What this layer is and is not
 *
 * Proxy is a fast redirect, not the authorization system. The API's `authGuard`
 * and `roleGuard` remain the real boundary. This exists so the user is bounced
 * to the sign-in route before a protected page renders.
 *
 * A session cookie is an httpOnly cookie scoped to the API origin. When the
 * deployment does not share a cookie domain, this server cannot see it — so we
 * cannot conclude "signed out" from its absence. In that case we let the
 * request through and the client-side `SessionGate` performs the check in the
 * browser, where the cookie always is available.
 *
 * This app additionally requires the `admin` role. A signed-in non-admin is
 * bounced to the sign-in route with `reason=forbidden` rather than shown an
 * admin shell they cannot use.
 */

/**
 * Cookie names Better Auth issues for this project.
 *
 * `apps/api/src/auth.ts` sets `advanced.cookiePrefix: "fc"`, so the real names
 * are `fc.session_token` / `fc.session_data` with a `__Secure-` prefix in
 * production. The previous list guessed `better-auth.*` and `fc-session`,
 * none of which the API ever sets.
 */
const SESSION_COOKIE_NAMES = [
  "fc.session_token",
  "__Secure-fc.session_token",
  "fc.session_data",
  "__Secure-fc.session_data",
] as const;

function sessionCookieHeader(request: NextRequest): string | null {
  const parts: string[] = [];
  for (const name of SESSION_COOKIE_NAMES) {
    const value = request.cookies.get(name)?.value;
    if (typeof value === "string" && value.length > 0) {
      parts.push(`${name}=${value}`);
    }
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

function apiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const isLoginRoute = pathname === "/login" || pathname.startsWith("/login/");
  const cookieHeader = sessionCookieHeader(request);

  // No cookie visible to this server. We cannot tell a logged-out user from a
  // user whose host-only API cookie we simply cannot see, so let the request
  // through; `SessionGate` resolves it in the browser.
  if (!cookieHeader) {
    return NextResponse.next();
  }

  let user: { role?: string | null } | null = null;
  try {
    const res = await fetch(`${apiBaseUrl()}/user/me`, {
      method: "GET",
      headers: { cookie: cookieHeader },
      cache: "no-store",
      redirect: "manual",
    });
    if (res.ok) {
      const payload = (await res.json()) as { user?: { role?: string | null } };
      user = payload.user ?? null;
    }
  } catch {
    // API unreachable — do not lock the user out on a transient failure.
    return NextResponse.next();
  }

  if (!user) {
    // A cookie is present but the API rejected it: expired, revoked or banned.
    if (isLoginRoute) return NextResponse.next();
    return redirectToLogin(request, "session-expired");
  }

  if (user.role && user.role !== "admin") {
    return redirectToLogin(request, "forbidden");
  }

  if (isLoginRoute) {
    // Already signed in — the sign-in page has no reason to render.
    const target = new URL("/dashboard", request.nextUrl.origin);
    return NextResponse.redirect(target);
  }

  return NextResponse.next();
}

function redirectToLogin(request: NextRequest, reason: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("reason", reason);
  url.searchParams.set("callbackUrl", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  /**
   * Everything except the sign-in route, Next.js internals and static files.
   *
   * Matcher values must be static constants so the build can analyse them; a
   * computed value is silently ignored.
   */
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|.*\\.[^/]+$).*)"],
};
