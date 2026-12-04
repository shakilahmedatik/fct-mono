/**
 * Client-safe session probe.
 *
 * This module deliberately has no framework imports and no dependency on
 * `createApiClient`, so it can be used from both client components and server
 * code without creating an import cycle. It performs a plain `fetch` against
 * the API's authenticated `GET /user/me` route.
 *
 * With the same-origin proxy (see `apiUrl`) the session cookie belongs to the
 * app's host, so both the Next.js server (forwarding the cookie) and the
 * browser can use this probe.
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
 * @returns The header value, or `null` when no session cookie is present. With
 * the same-origin proxy that means the visitor is signed out.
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

/** The page origin in a browser, `null` on the server. (No DOM lib here.) */
function browserOrigin(): string | null {
  const loc = (globalThis as { location?: { origin?: string } }).location;
  return typeof loc?.origin === "string" && loc.origin !== "null" ? loc.origin : null;
}

/**
 * Base URL of the API.
 *
 * Two deployment shapes are supported:
 *
 * - **Same-origin proxy** (console, admin): `NEXT_PUBLIC_API_URL` is a path
 *   such as `/api`. The Next.js app rewrites `/api/*` to the API, so the
 *   session cookie belongs to the app's own host and the Next.js server can
 *   read it. In the browser the path is resolved against the current origin;
 *   on the server the request goes straight to `API_INTERNAL_URL`.
 * - **Direct** (marketing site, tests): an absolute URL, used as-is.
 *
 * `NEXT_PUBLIC_*` values are inlined at build time, so this must stay a
 * literal property access.
 */
export function apiUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000").replace(
    /\/+$/,
    "",
  );
  if (/^https?:\/\//i.test(configured)) return configured;

  const path = configured.startsWith("/") ? configured : `/${configured}`;
  const origin = browserOrigin();
  if (origin) return `${origin}${path}`;

  // Server side: skip the app's own rewrite and talk to the API directly.
  return (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
}

/**
 * Origin Better Auth's client should talk to. It appends its own `/api/auth`
 * base path, which the same-origin rewrite forwards unchanged.
 */
export function authBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";
  if (/^https?:\/\//i.test(configured)) return configured.replace(/\/+$/, "");
  const origin = browserOrigin();
  if (origin) return origin;
  return (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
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
