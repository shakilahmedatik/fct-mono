import type { Metadata } from "next";
import { requirePermission } from "../../../lib/session";

export const metadata: Metadata = {
  title: "Audit Log",
  description: "Central platform audit log of admin, user, pipeline, and delivery events.",
};

/** Server-side permission gate for /audit. Mirrors the API route's requirement. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePermission({ dashboard: ["read"] });
  return <>{children}</>;
}
