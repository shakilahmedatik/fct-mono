import { fetchSessionUser } from "@repo/api-client/session-user";
import { SessionGate } from "@repo/ui";
import { requireRole } from "../../lib/session";

/**
 * Layout for every authenticated admin route.
 *
 * Two independent layers guard this subtree:
 *
 * 1. `requireRole("admin")` runs on the server. When the session cookie is
 *    visible to this server it rejects an expired, revoked or non-admin session
 *    before any protected markup is produced.
 * 2. `<SessionGate requireRole="admin">` re-checks in the browser, which is the only place the
 *    host-only API cookie is always available.
 */
export default async function AdminAppLayout({ children }: { children: React.ReactNode }) {
  await requireRole("admin");

  return (
    <SessionGate probe={fetchSessionUser} requireRole="admin">
      {children}
    </SessionGate>
  );
}
