import "./globals.css";
import { ThemeProvider, ThemeScript } from "@repo/ui";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "First Cup Console — Executive Dashboard",
  description: "Personalized intelligence feed, audio briefings, and preferences.",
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
