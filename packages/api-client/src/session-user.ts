/**
 * Client-safe session probe.
 *
 * This module deliberately has no framework imports and no dependency on
 * `createApiClient`, so it can be used from both client components and server
 * code without creating an import cycle. It performs a plain `fetch` against
 * the API's authenticated `GET /user/me` route.
 *
 * The browser is the authority here: the session cookie is an httpOnly cookie
 * scoped to the API origin, so only the browser can attach it reliably. That
 * makes this the check that actually works when the Next.js server sits on a
 * different origin and cannot see the cookie at all.
 */

/** The subset of the signed-in user the apps render. */
export interface SessionUser {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  plan: string | null;
  persona: string | null;
}

/**
 * Cookie names Better Auth issues for this project.
 *
 * `apps/api/src/auth.ts` sets `advanced.cookiePrefix: "fc"`, so the real names
 * are `fc.session_token` / `fc.session_data` with a `__Secure-` prefix in
 * production. Guessing `better-auth.*` (Better Auth's default) never matches —
 * which is exactly what the app's old, silently-ignored middleware did.
 */
export const SESSION_COOKIE_NAMES = [
  "fc.session_token",
  "__Secure-fc.session_token",
  "fc.session_data",
  "__Secure-fc.session_data",
] as const;

/**
 * Build a `Cookie` header from whichever session cookies a store exposes.
 *
 * @returns The header value, or `null` when no session cookie is visible. A
 * `null` result means "cannot tell" — never "signed out". Better Auth issues a
 * host-only cookie scoped to the API origin, so a Next.js server on a different
 * subdomain genuinely cannot see it.
 */
export function buildSessionCookieHeader(
  get: (name: string) => { value: string } | undefined,
): string | null {
  const parts: string[] = [];
  for (const name of SESSION_COOKIE_NAMES) {
    const entry = get(name);
    if (entry?.value) parts.push(`${name}=${entry.value}`);
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

/**
 * Base URL of the API.
 *
 * `NEXT_PUBLIC_*` values are inlined at build time, so this must stay a
 * literal property access.
 */
export function apiUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
}

/**
 * Fetch the signed-in user, or `null` when there is no valid session.
 *
 * Never throws: a network error, a 401, or a malformed payload all resolve to
 * `null`, because every caller treats "no session" the same way.
 *
 * @param init - Optional `fetch` overrides (used by server callers to forward
 * the incoming cookie header).
 */
export async function fetchSessionUser(
  init: { cookie?: string } = {},
): Promise<SessionUser | null> {
  const headers: Record<string, string> = {};
  if (init.cookie) {
    headers.cookie = init.cookie;
  }

  try {
    const res = await fetch(`${apiUrl()}/user/me`, {
      method: "GET",
      headers,
      credentials: "include",
      redirect: "manual",
    });

    if (!res.ok) return null;

    const payload = (await res.json()) as { user?: SessionUser | null };
    const user = payload.user;
    if (!user || typeof user.id !== "string" || user.id.length === 0) return null;

    return user;
  } catch {
    return null;
  }
}
