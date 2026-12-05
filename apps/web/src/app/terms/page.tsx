import { Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms governing your use of First Cup Tech daily briefings, audio editions, and Console.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <div className="container mx-auto max-w-4xl px-4 py-12 sm:py-16 space-y-8">
      <header className="space-y-2 border-b border-border/60 pb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent">Legal</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
          Terms of Service
        </h1>
        <p className="text-sm text-muted-foreground">
          Last updated: December 5, 2026 &middot; First Cup Tech
        </p>
      </header>

      <div className="space-y-6">
        <Card className="border-border/70 bg-card shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg">1. Service Scope</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              First Cup Tech provides curated daily engineering intelligence, summaries, and spoken
              audio briefings delivered through the web reader, Console dashboard, email, and
              optional Telegram integration.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg">2. Accounts &amp; Acceptable Use</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              You are responsible for safeguarding your login credentials and connected OAuth
              accounts. Automated scraping, abuse of API rate limits, or attempts to access other
              users&apos; accounts or delivery channels is prohibited.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg">3. Content &amp; Availability</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              Briefings are compiled for informational purposes with attribution links to primary
              sources. While we strive for reliable daily delivery at 00:00 UTC, features are
              provided on an as-is basis during Early Access.
            </p>
            <p>
              Questions about these terms? Contact us at{" "}
              <Link href="/contact" className="text-accent underline underline-offset-4">
                firstcup.tech/contact
              </Link>{" "}
              or <span className="font-mono text-foreground">support@firstcup.tech</span>.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
