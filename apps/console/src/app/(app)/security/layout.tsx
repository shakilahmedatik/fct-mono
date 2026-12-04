import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Security & Sessions",
  description: "Manage email verification, password updates, and active browser sessions.",
};

export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  return children;
}
