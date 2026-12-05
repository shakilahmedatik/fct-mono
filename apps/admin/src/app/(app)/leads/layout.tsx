import type { Metadata } from "next";
import { requirePermission } from "../../../lib/session";

export const metadata: Metadata = {
  title: "Leads & Inbox",
  description: "Review contact form inquiries and newsletter subscribers.",
};

/** Server-side permission gate for /leads. Mirrors the API route's requirement. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePermission({ dashboard: ["read"] });
  return <>{children}</>;
}
