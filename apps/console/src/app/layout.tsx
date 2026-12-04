import "./globals.css";
import { ThemeProvider, ThemeScript } from "@repo/ui";
import type { Metadata } from "next";
import { APP_URL } from "../lib/config";

const baseUrl = (() => {
  try {
    return new URL(APP_URL);
  } catch {
    return new URL("https://app.firstcup.tech");
  }
})();

export const metadata: Metadata = {
  metadataBase: baseUrl,
  title: {
    default: "First Cup Console — Daily Tech & Audio Briefings",
    template: "%s | First Cup Console",
  },
  description:
    "Your daily engineering briefing console: listen to morning audio editions, save stories, customize topic interests, and link Telegram delivery.",
  keywords: [
    "First Cup Console",
    "tech briefing dashboard",
    "audio tech news",
    "developer intelligence",
  ],
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * Root layout: document shell only.
 *
 * The subscriber shell deliberately lives in the authenticated `(app)` group layout
 * instead of here, so the sign-in page renders without the subscriber
 * navigation around it.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ThemeScript defaultTheme="system" />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased selection:bg-accent/20 selection:text-accent">
        <ThemeProvider defaultTheme="system">{children}</ThemeProvider>
      </body>
    </html>
  );
}
