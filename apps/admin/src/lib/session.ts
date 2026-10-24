import {
  buildSessionCookieHeader,
  fetchSessionUser,
  type SessionUser,
} from "@repo/api-client/session-user";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

/**
 * Server-side session and role guard for the admin app.
 *
 * Same cross-origin caveat as the console: the session cookie is scoped to the
 * API origin, so when the deployment does not share a cookie domain this
 * server cannot see it and must not treat its absence as "signed out".
 * `<SessionGate requireRole="admin">` performs the authoritative check in the
 * browser.
 *
 * The API's `authGuard` and `roleGuard("admin")` remain the real boundary.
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
 * Guard the authenticated admin area.
 *
 * @param role - Role required to view the subtree (this app requires `admin`).
 * @returns The resolved session, or `null` when it could not be determined on
 * this server and the client gate will handle it.
 */
export async function requireRole(role: string): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session) {
    const cookieStore = await cookies();
    const visible = buildSessionCookieHeader((name) => cookieStore.get(name));
    if (visible) {
      redirect("/login?reason=session-expired");
    }
    return null;
  }

  // Only enforce when the role is actually known; a role that could not be read
  // here is handled by the client gate, which has the real session.
  if (session.role && session.role !== role) {
    redirect("/login?reason=forbidden");
  }

  return session;
}
