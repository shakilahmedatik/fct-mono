import { fetchSessionUser } from "@repo/api-client/session-user";
import { SessionGate } from "@repo/ui";
import { ConsoleShell } from "../../components/console-shell";
import { requireSession } from "../../lib/session";

/**
 * Layout for every authenticated console route.
 *
 * Two independent layers guard this subtree:
 *
 * 1. `requireSession()` runs on the server. When the session cookie is visible
 *    to this server it rejects an expired or revoked session before any
 *    protected markup is produced.
 * 2. `<SessionGate>` re-checks in the browser, which is the only place the
 *    host-only API cookie is always available.
 */
export default async function ConsoleAppLayout({ children }: { children: React.ReactNode }) {
  await requireSession();

  return (
    <SessionGate probe={fetchSessionUser}>
      <ConsoleShell>{children}</ConsoleShell>
    </SessionGate>
  );
}
