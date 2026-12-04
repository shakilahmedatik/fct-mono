import { ConsoleSessionGate } from "../../components/console-session-gate";
import { ConsoleShell } from "../../components/console-shell";
import { requireSession } from "../../lib/session";

/**
 * Layout for every authenticated console route.
 *
 * 1. `requireSession()` runs on the server and is authoritative: the session
 *    cookie is first-party to this app (same-origin `/api` rewrite), so an
 *    anonymous or expired request never receives protected markup.
 * 2. `<ConsoleSessionGate>` only catches a session that expires while a tab stays
 *    open, and bounces the user back to sign-in.
 */
export default async function ConsoleAppLayout({ children }: { children: React.ReactNode }) {
  await requireSession();

  return (
    <ConsoleSessionGate>
      <ConsoleShell>{children}</ConsoleShell>
    </ConsoleSessionGate>
  );
}
