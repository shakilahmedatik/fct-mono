import {
  buildSessionCookieHeader,
  fetchSessionUser,
  type SessionUser,
} from "@repo/api-client/session-user";
import {
  hasPermission,
  isBackOfficeRole,
  type PermissionRequest,
} from "@repo/shared-types/permissions";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

/**
 * Server-side session and permission guards for the admin app.
 *
 * The browser talks to the API through this app's `/api/*` rewrite (see
 * `next.config.ts`), so the session cookie belongs to this host and these
 * checks are authoritative for page rendering. Permissions come from the same
 * matrix the API enforces (`@repo/shared-types/permissions`).
 *
 * The API's `authGuard` + `requirePermission` remain the boundary for data.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  // `cookies()` is async in Next.js 15+.
  const cookieStore = await cookies();
  const cookieHeader = buildSessionCookieHeader((name) => cookieStore.get(name));
  if (!cookieHeader) return null;
  return fetchSessionUser({ cookie: cookieHeader });
});

async function requireSignedIn(): Promise<SessionUser> {
  const session = await getSession();
  if (session) return session;

  const cookieStore = await cookies();
  const hadCookie = buildSessionCookieHeader((name) => cookieStore.get(name)) !== null;
  redirect(hadCookie ? "/login?reason=session-expired" : "/login");
}

/**
 * Guard the back-office area: any `support` or `admin` user.
 * Signed-in users without a back-office role get the 403 page, not a login loop.
 */
export async function requireBackOffice(): Promise<SessionUser> {
  const session = await requireSignedIn();
  if (!isBackOfficeRole(session.role)) redirect("/forbidden");
  return session;
}

/** Guard a page that needs a specific permission, e.g. `{ playground: ["use"] }`. */
export async function requirePermission(permissions: PermissionRequest): Promise<SessionUser> {
  const session = await requireBackOffice();
  if (!hasPermission(session.role, permissions)) redirect("/forbidden");
  return session;
}
