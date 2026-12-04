import { AdminSessionGate } from "../../components/admin-session-gate";
import { requireBackOffice } from "../../lib/session";

/**
 * Layout for every authenticated admin route.
 *
 * 1. `requireBackOffice()` runs on the server and is authoritative: the session
 *    cookie is first-party to this app (same-origin `/api` rewrite), so an
 *    anonymous, expired or non-back-office request never receives protected
 *    markup. Each section's own `layout.tsx` then checks its permission.
 * 2. `<AdminSessionGate>` only catches a session that expires while a tab stays
 *    open, and bounces the user back to sign-in.
 */
export default async function AdminAppLayout({ children }: { children: React.ReactNode }) {
  await requireBackOffice();

  return <AdminSessionGate>{children}</AdminSessionGate>;
}
