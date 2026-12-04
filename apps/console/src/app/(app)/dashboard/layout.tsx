import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Listen to today's audio briefing and browse your curated tech intelligence feed.",
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
