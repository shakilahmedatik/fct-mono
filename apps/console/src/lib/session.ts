import {
  buildSessionCookieHeader,
  fetchSessionUser,
  type SessionUser,
} from "@repo/api-client/session-user";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

/**
 * Server-side session guard for the console app.
 *
 * The API and this app are different origins. Better Auth issues an httpOnly
 * cookie scoped to the API origin, so this server only sees it when the
 * deployment shares a cookie domain (`COOKIE_DOMAIN`). That makes this check an
 * *optimisation* in front of the render, not the authority:
 *
 * - Cookie visible here → an expired, revoked or banned session is rejected
 *   before any protected markup is produced.
 * - Cookie not visible → we cannot conclude anything, so this module does NOT
 *   eject the user. `<SessionGate>` re-checks in the browser, where the cookie
 *   always is available.
 *
 * The API's `authGuard` remains the real security boundary.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  // `cookies()` is async in Next.js 15+.
  const cookieStore = await cookies();
  const cookieHeader = buildSessionCookieHeader((name) => cookieStore.get(name));
  if (!cookieHeader) return null;

  // An unreachable API must not lock the user out on a transient failure.
  return fetchSessionUser({ cookie: cookieHeader });
});

/**
 * Guard the authenticated area of the console.
 *
 * @returns The resolved session, or `null` when it could not be determined on
 * this server and the client gate will handle it.
 */
export async function requireSession(): Promise<SessionUser | null> {
  const session = await getSession();
  if (session) return session;

  const cookieStore = await cookies();
  const visible = buildSessionCookieHeader((name) => cookieStore.get(name));
  if (visible) {
    redirect("/login?reason=session-expired");
  }

  return null;
}
