import "./globals.css";
import { ThemeProvider, ThemeScript } from "@repo/ui";
import type { Metadata } from "next";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import { WEB_URL } from "../lib/config";

const baseUrl = (() => {
  try {
    return new URL(WEB_URL);
  } catch {
    return new URL("https://firstcup.tech");
  }
})();

export const metadata: Metadata = {
  metadataBase: baseUrl,
  title: {
    default: "First Cup Tech — Daily Tech News & Audio Briefings",
    template: "%s | First Cup Tech",
  },
  description:
    "Curated software engineering, systems, AI, and cybersecurity stories distilled every morning into a crisp read and a 3-minute audio brief.",
  keywords: [
    "tech news",
    "software engineering briefing",
    "AI news digest",
    "daily audio briefing",
    "systems engineering",
    "cybersecurity news",
    "developer newsletter",
    "First Cup Tech",
  ],
  authors: [{ name: "First Cup Tech", url: baseUrl.toString() }],
  creator: "First Cup Tech",
  publisher: "First Cup Tech",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: baseUrl.toString(),
    siteName: "First Cup Tech",
    title: "First Cup Tech — Daily Tech News & Audio Briefings",
    description:
      "Valuable tech news before your first sip — delivered cleanly via web reader, email, and Telegram audio.",
  },
  twitter: {
    card: "summary_large_image",
    title: "First Cup Tech — Daily Tech News & Audio Briefings",
    description:
      "Curated software engineering, AI, and security stories every morning in one crisp read and 3-minute audio brief.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

/**
 * RootLayout for First Cup Tech marketing web application.
 * Shell integrates SiteHeader (with brand "First Cup", navigation routes including Pricing, Contact, and Console /login link)
 * and SiteFooter.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ThemeScript defaultTheme="system" />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased flex flex-col selection:bg-accent/20 selection:text-accent">
        <ThemeProvider defaultTheme="system">
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </ThemeProvider>
      </body>
    </html>
  );
}
