import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Preferences",
  description: "Manage topic interests, audio speed, email delivery, and Telegram bot connection.",
};

export default function PreferencesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
