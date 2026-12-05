import { Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How First Cup Tech collects, uses, and protects your account, preference, and delivery data.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="container mx-auto max-w-4xl px-4 py-12 sm:py-16 space-y-8">
      <header className="space-y-2 border-b border-border/60 pb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent">Legal</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
          Privacy Policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Last updated: December 5, 2026 &middot; First Cup Tech
        </p>
      </header>

      <div className="space-y-6">
        <Card className="border-border/70 bg-card shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg">1. Information We Collect</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              When you create a First Cup Tech account using email/password or OAuth (Google or
              GitHub), we store your name, email address, verification status, and authentication
              provider identifier.
            </p>
            <p>
              If you choose to configure delivery preferences or link Telegram, we store your topic
              interests, audio playback preferences, and the verified Telegram chat ID and username
              needed to deliver your daily briefings.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg">2. How We Use Your Information</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              We use your account data strictly to authenticate you, personalize your morning
              briefing preferences, send requested email or Telegram digests, and deliver security
              or account verification emails.
            </p>
            <p>
              We never sell your personal information or share your email address or Telegram chat
              ID with third-party advertisers.
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card shadow-xs">
          <CardHeader>
            <CardTitle className="text-lg">3. Data Security &amp; Retention</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2 leading-relaxed">
            <p>
              Sessions use HTTP-only secure cookies. Single-use Telegram linking codes and
              verification tokens expire automatically. You can update your delivery preferences or
              disable Email or Telegram delivery at any time from your Console.
            </p>
            <p>
              For account deletion or privacy inquiries, reach us via the{" "}
              <Link href="/contact" className="text-accent underline underline-offset-4">
                contact page
              </Link>{" "}
              or email <span className="font-mono text-foreground">support@firstcup.tech</span>.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
