import { createApiClient } from "@repo/api-client";
import { Badge, Button, Card, CardDescription, CardHeader, CardTitle } from "@repo/ui";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Headphones,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { AudioDigestPreview, type LatestBriefingData } from "../components/audio-digest-preview";
import { appUrl } from "../lib/config";

async function getLatestBriefing(): Promise<LatestBriefingData | null> {
  try {
    const client = createApiClient();
    const res = await client.digests.public.latest.$get();
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.digest) return null;

    return {
      title: data.digest.title || "Daily Engineering Digest",
      durationSec: data.digest.audioBrief?.durationSec || 180,
      items: (data.digest.items || []).slice(0, 3).map((item) => ({
        id: item.id,
        title: item.title,
        source: item.source,
        summary: item.summary,
        topics: item.topics,
      })),
    };
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const briefing = await getLatestBriefing();

  return (
    <div className="flex flex-col items-center">
      {/* ================================================================= */}
      {/* 1. Hero Section                                                   */}
      {/* ================================================================= */}
      <section className="relative w-full overflow-hidden py-20 md:py-28 flex flex-col items-center text-center px-4 sm:px-6">
        <div className="relative z-10 max-w-4xl mx-auto flex flex-col items-center">
          <Badge
            variant="success"
            className="mb-6 px-3.5 py-1 text-xs font-semibold gap-2 shadow-xs"
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-accent" />
            </span>
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>Early Access — Free Daily Tech Briefings</span>
          </Badge>

          <h1 className="text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight text-foreground leading-[1.08]">
            Valuable Tech News{" "}
            <span className="text-accent block sm:inline">Before Your First Sip.</span>
          </h1>

          <p className="mt-6 max-w-2xl text-lg sm:text-xl text-muted-foreground leading-relaxed">
            First Cup does the hard part for you—hunting down the freshest, most worthwhile
            engineering, AI, and security stories from the wild every morning and distilling them
            into one crisp read and a 3-minute audio brief.
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <a href={appUrl("/")}>
              <Button
                variant="primary"
                size="lg"
                className="gap-2 text-base px-8 h-12 shadow-md cursor-pointer"
              >
                <span>Open Console</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </a>
            <a href="#preview">
              <Button variant="outline" size="lg" className="h-12 px-6 gap-2 cursor-pointer">
                <Headphones className="h-4 w-4 text-accent" />
                <span>Preview Today&apos;s Brief</span>
              </Button>
            </a>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-accent" /> Telegram &amp; Email Delivery
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-accent" /> 3-Minute Audio Edition
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-accent" /> Zero Hype or Clickbait
            </span>
          </div>
        </div>

        {/* Live Audio Briefing Card Preview */}
        <div id="preview" className="relative z-10 mt-16 w-full max-w-3xl mx-auto scroll-mt-24">
          <AudioDigestPreview briefing={briefing} />
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2. Value Proposition Grid                                         */}
      {/* ================================================================= */}
      <section
        id="features"
        className="w-full max-w-6xl mx-auto py-24 px-4 sm:px-6 border-t border-border/40"
      >
        <div className="text-center max-w-2xl mx-auto mb-16">
          <Badge variant="outline" className="mb-4">
            Why First Cup
          </Badge>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
            Stay Sharp Without Opening Fifty Tabs
          </h2>
          <p className="mt-3 text-muted-foreground text-base">
            Built for engineers, architects, and builders who want the real story behind
            today&apos;s releases—without wading through noise.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <Card className="hover:border-accent/40 transition-colors">
            <CardHeader>
              <div className="h-10 w-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2 border border-accent/20">
                <Clock className="h-5 w-5" />
              </div>
              <CardTitle>Strictly 3 Minutes</CardTitle>
              <CardDescription>
                One focused daily edition covering the stories that actually matter—sized for your
                morning coffee instead of an hour of scrolling.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="hover:border-accent/40 transition-colors">
            <CardHeader>
              <div className="h-10 w-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2 border border-accent/20">
                <Headphones className="h-5 w-5" />
              </div>
              <CardTitle>Listen Anywhere</CardTitle>
              <CardDescription>
                Every edition ships with a spoken audio briefing so you can catch up on your
                commute, walk, or before standup.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="hover:border-accent/40 transition-colors">
            <CardHeader>
              <div className="h-10 w-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2 border border-accent/20">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <CardTitle>Substance Over Noise</CardTitle>
              <CardDescription>
                We skip generic listicles, PR hype, and hollow announcements so you only see work
                worth your engineering attention.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="hover:border-accent/40 transition-colors">
            <CardHeader>
              <div className="h-10 w-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2 border border-accent/20">
                <Send className="h-5 w-5" />
              </div>
              <CardTitle>Telegram Delivery</CardTitle>
              <CardDescription>
                Connect your Telegram account once and receive the daily brief and audio note
                directly inside your chat every morning.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="hover:border-accent/40 transition-colors">
            <CardHeader>
              <div className="h-10 w-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2 border border-accent/20">
                <Mail className="h-5 w-5" />
              </div>
              <CardTitle>Clean Email Editions</CardTitle>
              <CardDescription>
                Prefer your inbox? Get a crisp morning summary with direct links to original sources
                and why each story matters.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="hover:border-accent/40 transition-colors">
            <CardHeader>
              <div className="h-10 w-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2 border border-accent/20">
                <BookOpen className="h-5 w-5" />
              </div>
              <CardTitle>Searchable Web Archive</CardTitle>
              <CardDescription>
                Read today&apos;s edition or revisit past briefings anytime in the web console or
                public briefing archive.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 3. FAQ Grid Section                                               */}
      {/* ================================================================= */}
      <section className="w-full max-w-5xl mx-auto py-20 px-4 sm:px-6 border-t border-border/40">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <Badge variant="outline" className="mb-4">
            FAQ
          </Badge>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
            Common Questions
          </h2>
          <p className="mt-3 text-muted-foreground text-sm sm:text-base">
            Straight answers about what First Cup delivers each morning.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card className="p-6">
            <h3 className="font-semibold text-base text-foreground mb-2">
              What kind of stories does First Cup cover?
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Software engineering, systems architecture, AI breakthroughs, developer tools, and
              security advisories—filtered down to the handful of developments actually worth your
              time today.
            </p>
          </Card>

          <Card className="p-6">
            <h3 className="font-semibold text-base text-foreground mb-2">
              How do I receive the daily briefing?
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              You can read and listen inside the web console, receive daily drops via Telegram, or
              get the written edition delivered directly by email.
            </p>
          </Card>

          <Card className="p-6">
            <h3 className="font-semibold text-base text-foreground mb-2">
              When does a new edition come out?
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              A fresh global edition is published once every morning (00:00 UTC / 6:00 AM BST) so
              the day&apos;s top stories are waiting before you start work.
            </p>
          </Card>

          <Card className="p-6">
            <h3 className="font-semibold text-base text-foreground mb-2">
              Does First Cup cost anything right now?
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              No. First Cup is currently in free Early Access—all daily briefings, audio editions,
              and Telegram/email delivery are unlocked with no credit card required.
            </p>
          </Card>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 4. Final Call-to-Action Banner Card                               */}
      {/* ================================================================= */}
      <section className="w-full max-w-5xl mx-auto py-20 px-4 sm:px-6">
        <Card className="relative overflow-hidden rounded-3xl border border-accent/30 bg-card p-10 md:p-16 text-center shadow-2xl">
          <div className="relative z-10 max-w-2xl mx-auto">
            <Badge variant="success" className="mb-6">
              Start Your Morning Ritual
            </Badge>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-foreground leading-tight">
              Get Tomorrow&apos;s Briefing Ready Before You Wake Up
            </h2>
            <p className="mt-4 text-base sm:text-lg text-muted-foreground leading-relaxed">
              Sign in to the console to connect Telegram or email and start receiving your daily
              3-minute tech edition.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <a href={appUrl("/")}>
                <Button
                  variant="primary"
                  size="lg"
                  className="h-12 px-8 text-base gap-2 cursor-pointer shadow-md"
                >
                  <span>Get Started Free</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </a>
              <Link href="/blog">
                <Button variant="outline" size="lg" className="h-12 px-6 cursor-pointer">
                  Read Briefing Archive
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      </section>
    </div>
  );
}
