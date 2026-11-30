import { requirePermission } from "../../../lib/session";

/** Server-side permission gate for /users. Mirrors the API route's requirement. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePermission({ user: ["list"] });
  return <>{children}</>;
}
