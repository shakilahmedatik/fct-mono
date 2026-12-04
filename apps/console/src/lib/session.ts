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
 * The browser talks to the API through this app's `/api/*` rewrite (see
 * `next.config.ts`), so Better Auth's session cookie belongs to this host and
 * is always visible here. This check is therefore authoritative for page
 * rendering: no session, no protected markup.
 *
 * The API's `authGuard` remains the boundary for the data itself.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  // `cookies()` is async in Next.js 15+.
  const cookieStore = await cookies();
  const cookieHeader = buildSessionCookieHeader((name) => cookieStore.get(name));
  if (!cookieHeader) return null;
  return fetchSessionUser({ cookie: cookieHeader });
});

/**
 * Guard the authenticated area of the console.
 *
 * @returns The signed-in user. Redirects to `/login` otherwise.
 */
export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (session) return session;

  const cookieStore = await cookies();
  const hadCookie = buildSessionCookieHeader((name) => cookieStore.get(name)) !== null;
  redirect(hadCookie ? "/login?reason=session-expired" : "/login");
}
