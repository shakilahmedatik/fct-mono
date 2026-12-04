import { createApiClient } from "@repo/api-client";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card } from "@repo/ui";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  CheckCircle2,
  Clock,
  Headphones,
  Share2,
  Sparkles,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { appUrl } from "../../../lib/config";
import { sanitizeHtml } from "../../../lib/sanitize-html";

interface BlogPostDetailProps {
  params: Promise<{ slug: string }>;
}

interface StaticBlogPost {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  categoryLabel: string;
  readTime: string;
  publishedAt: string;
  author: {
    name: string;
    role: string;
    initials: string;
    bio: string;
  };
  keyTakeaways: string[];
  contentHtml?: string;
  tags: string[];
}

async function getBlogPost(slug: string): Promise<StaticBlogPost | null> {
  try {
    const client = createApiClient();
    const res = await client.blog[":slug"].$get({ param: { slug } });
    if (res.ok) {
      const data = await res.json();
      if ("post" in data && data.post) {
        return {
          slug: data.post.slug,
          title: data.post.title,
          excerpt: data.post.excerpt,
          category: data.post.tags?.includes("ai") ? "ai" : "engineering",
          categoryLabel: data.post.tags?.includes("ai") ? "AI" : "Engineering",
          readTime: "4 min read",
          publishedAt: data.post.publishedAt,
          author: {
            name: "First Cup Editorial",
            role: "Daily Tech Intelligence",
            initials: "FC",
            bio: "Synthesized daily from high-signal engineering, systems, AI, and security stories.",
          },
          keyTakeaways: [],
          contentHtml: data.post.contentHtml,
          tags: data.post.tags || [],
        };
      }
    }
  } catch {
    // Return null so Next.js renders a clean 404 when the API or post is unavailable.
  }

  return null;
}

async function getRelatedPosts(currentSlug: string): Promise<StaticBlogPost[]> {
  try {
    const client = createApiClient();
    const res = await client.blog.posts.$get({ query: { limit: 4 } });
    if (!res.ok) return [];
    const data = await res.json();
    if (!data.posts) return [];
    return data.posts
      .filter((p) => p.slug !== currentSlug)
      .slice(0, 2)
      .map((p) => ({
        slug: p.slug,
        title: p.title,
        excerpt: p.excerpt,
        category: p.tags?.includes("ai") ? "ai" : "engineering",
        categoryLabel: p.tags?.includes("ai") ? "AI" : "Engineering",
        readTime: "4 min read",
        publishedAt: p.publishedAt,
        author: {
          name: "First Cup Editorial",
          role: "Daily Tech Intelligence",
          initials: "FC",
          bio: "",
        },
        keyTakeaways: [],
        tags: p.tags || [],
      }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: BlogPostDetailProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getBlogPost(slug);
  if (!post) {
    return {
      title: "Briefing Not Found",
      robots: { index: false, follow: false },
    };
  }
  return {
    title: post.title,
    description: post.excerpt,
    keywords: post.tags,
    alternates: {
      canonical: `/blog/${post.slug}`,
    },
    openGraph: {
      type: "article",
      title: post.title,
      description: post.excerpt,
      url: `/blog/${post.slug}`,
      publishedTime: post.publishedAt,
      tags: post.tags,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.excerpt,
    },
  };
}

export default async function BlogPostPage({ params }: BlogPostDetailProps) {
  const { slug } = await params;
  const post = await getBlogPost(slug);

  if (!post) {
    notFound();
  }

  const relatedPosts = await getRelatedPosts(post.slug);

  const dateStr = new Date(post.publishedAt).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return (
    <article className="container mx-auto max-w-4xl py-16 px-4 sm:px-6">
      {/* Back to Blog Navigation */}
      <Link
        href="/blog"
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors group mb-10"
      >
        <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
        <span>Back to Intelligence Archive</span>
      </Link>

      {/* Article Header */}
      <header className="mb-12 space-y-6 border-b border-border/50 pb-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success" className="gap-1 px-3 py-1">
              <Sparkles className="h-3 w-3" />
              <span>{post.categoryLabel}</span>
            </Badge>
            <div className="flex gap-1.5">
              {post.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs">
                  #{tag}
                </Badge>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {post.readTime}
            </span>
          </div>
        </div>

        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-foreground leading-[1.15]">
          {post.title}
        </h1>

        <p className="text-lg sm:text-xl text-muted-foreground leading-relaxed">{post.excerpt}</p>

        {/* Author & Meta Row */}
        <div className="pt-4 flex flex-wrap items-center justify-between gap-4 border-t border-border/40">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/15 text-accent font-bold text-sm border border-accent/20">
              {post.author.initials}
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">{post.author.name}</p>
              <p className="text-xs text-muted-foreground">{post.author.role}</p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5 font-medium">
              <Calendar className="h-3.5 w-3.5" />
              {dateStr}
            </span>
            <div className="hidden sm:flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-muted-foreground"
                aria-label="Save this article to your reading list"
                title="Save to reading list"
              >
                <Bookmark className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-muted-foreground"
                aria-label="Share this article"
                title="Share this article"
              >
                <Share2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Executive Summary / Key Takeaways Callout */}
      <div className="mb-12">
        <Alert variant="info" className="p-6 rounded-2xl border-accent/30 bg-accent/5">
          <AlertTitle className="text-base font-bold text-foreground flex items-center gap-2 mb-3">
            <CheckCircle2 className="h-5 w-5 text-accent" />
            <span>Executive Summary & Strategic Takeaways</span>
          </AlertTitle>
          <AlertDescription className="space-y-2.5 text-sm text-foreground/90">
            {post.keyTakeaways.map((takeaway) => (
              <div key={takeaway} className="flex items-start gap-2.5">
                <span className="h-1.5 w-1.5 rounded-full bg-accent mt-2 shrink-0" />
                <span className="leading-relaxed">{takeaway}</span>
              </div>
            ))}
          </AlertDescription>
        </Alert>
      </div>

      {/* Editorial Content */}
      <div className="prose dark:prose-invert max-w-none text-foreground leading-relaxed space-y-8 text-base sm:text-lg">
        {post.contentHtml ? (
          /*
           * `post.contentHtml` is sanitised server-side by the API/pipeline
           * before it is persisted — that is the control that matters. The
           * extra `sanitizeHtml()` pass below is defence in depth: it removes
           * any script-bearing construct that could reach the browser through
           * an unsanitised or legacy row. No client-side sanitiser can make
           * untrusted HTML safe on its own, so the server-side pass must stay.
           */
          <div
            className="space-y-6 [&_p]:leading-relaxed [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:tracking-tight [&_h2]:mt-8 [&_h2]:mb-4 [&_h3]:text-xl [&_h3]:font-semibold"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(post.contentHtml) }}
          />
        ) : (
          <>
            <section className="space-y-4">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                The Shift in Inference Unit Economics
              </h2>
              <p className="text-muted-foreground">
                For the past twenty-four months, enterprise adoption of open-weight large language
                models has run headfirst into a harsh economic ceiling: high-density GPU memory
                footprints. Hosting a dense 70B parameter model typically mandated an 8-way H100
                node simply to accommodate the FP16 weights and expanding multi-turn KV-caches.
              </p>
              <p className="text-muted-foreground">
                Recent advancements in block-wise 8-bit floating-point (FP8) representations and
                4-bit activation-aware quantization have fundamentally altered this calculation. By
                shifting the computational graph to asynchronous FP8 matrix multiplication kernels,
                memory consumption drops drastically while preserving downstream reasoning scores.
              </p>
            </section>

            {/* Blockquote with Accent Highlight */}
            <div className="border-l-4 border-accent pl-6 py-4 my-8 bg-muted/30 rounded-r-xl">
              <blockquote className="text-lg italic font-medium text-foreground">
                &ldquo;Quantization is no longer an approximation compromise — it is the
                foundational standard for production deployment economics in private VPC
                environments.&rdquo;
              </blockquote>
              <p className="text-xs text-muted-foreground mt-2 font-mono uppercase">
                — FirstCup Research Infrastructure Working Group
              </p>
            </div>

            {/* Production Code Snippet Card */}
            <div className="my-8 rounded-xl border border-border bg-card overflow-hidden shadow-md">
              <div className="flex items-center justify-between px-4 py-3 bg-muted/60 border-b border-border">
                <div className="flex items-center gap-2">
                  <div className="flex gap-1.5">
                    <div className="h-3 w-3 rounded-full bg-red-500/80" />
                    <div className="h-3 w-3 rounded-full bg-yellow-500/80" />
                    <div className="h-3 w-3 rounded-full bg-emerald-500/80" />
                  </div>
                  <span className="text-xs font-mono text-muted-foreground ml-2">
                    packages/pipeline/src/inference/engine.ts
                  </span>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  TypeScript
                </Badge>
              </div>
              <div className="p-4 bg-muted/20 font-mono text-xs sm:text-sm text-foreground overflow-x-auto leading-relaxed">
                <pre>{`// High-throughput quantized inference pipeline configuration
export const inferenceEngineConfig = {
  model: "deepseek-ai/DeepSeek-V3",
  quantization: "fp8_e4m3",
  kvCacheDtype: "fp8",
  tensorParallelSize: 2,
  maxModelLen: 16384,
  gpuMemoryUtilization: 0.92,
  enforceEager: false,
};`}</pre>
              </div>
            </div>

            <section className="space-y-4">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Strategic Recommendations for Engineering Leadership
              </h2>
              <p className="text-muted-foreground">
                When assessing internal model hosting versus proprietary API endpoints, consider the
                following benchmarks:
              </p>
              <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
                <li>
                  <strong className="text-foreground">Audit your memory ceilings:</strong> Validate
                  whether your current deployment relies on FP16 weights before purchasing
                  additional accelerator capacity.
                </li>
                <li>
                  <strong className="text-foreground">Benchmark continuous batching:</strong>{" "}
                  Combine FP8 storage with vLLM or TensorRT-LLM dynamic batching to achieve 3x
                  request density per physical node.
                </li>
                <li>
                  <strong className="text-foreground">Measure TTFT (Time to First Token):</strong>{" "}
                  In low-latency interactive voice applications, KV-cache compression is the single
                  largest determinant of user perceived responsiveness.
                </li>
              </ul>
            </section>
          </>
        )}
      </div>

      {/* Author Bio Footer Card */}
      <div className="mt-16">
        <Card className="p-6 sm:p-8 bg-card border-border/70 shadow-sm">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/15 text-accent font-extrabold text-xl border border-accent/30 shrink-0">
              {post.author.initials}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-lg font-bold text-foreground">{post.author.name}</h4>
                <Badge variant="secondary" className="text-xs">
                  Author
                </Badge>
              </div>
              <p className="text-xs font-semibold text-accent">{post.author.role}</p>
              <p className="text-sm text-muted-foreground leading-relaxed">{post.author.bio}</p>
            </div>
          </div>
        </Card>
      </div>

      {/* Audio Briefing Console Callout Card */}
      <div className="mt-8">
        <Card className="p-6 bg-gradient-to-r from-card via-accent/5 to-card border-accent/30 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent text-accent-foreground shrink-0 shadow-xs">
              <Headphones className="h-6 w-6" />
            </div>
            <div>
              <h5 className="font-bold text-foreground">Prefer listening during your commute?</h5>
              <p className="text-xs text-muted-foreground mt-0.5">
                First Cup generates an audio version of this briefing with studio voice narration.
              </p>
            </div>
          </div>
          <a href={appUrl("/")} className="shrink-0 w-full sm:w-auto">
            <Button variant="primary" className="w-full gap-2 cursor-pointer">
              <span>Open in Console</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </a>
        </Card>
      </div>

      {relatedPosts.length > 0 && (
        <div className="mt-16 pt-12 border-t border-border/50">
          <div className="flex items-center justify-between mb-8">
            <h3 className="text-2xl font-bold tracking-tight text-foreground">
              Recent Tech Briefings
            </h3>
            <Link
              href="/blog"
              className="text-xs text-accent hover:underline flex items-center gap-1 font-medium"
            >
              <span>Explore all briefings</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {relatedPosts.map((related) => (
              <Link key={related.slug} href={`/blog/${related.slug}`} className="block group">
                <Card
                  interactive
                  className="p-6 h-full flex flex-col justify-between hover:border-accent/40"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <Badge variant="outline" className="text-[10px]">
                        {related.categoryLabel}
                      </Badge>
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {related.readTime}
                      </span>
                    </div>
                    <h4 className="text-base font-bold text-foreground group-hover:text-accent transition-colors line-clamp-2">
                      {related.title}
                    </h4>
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {related.excerpt}
                    </p>
                  </div>
                  <div className="pt-4 mt-4 border-t border-border/30 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{related.author.name}</span>
                    <span className="text-accent font-medium group-hover:translate-x-0.5 transition-transform flex items-center gap-1">
                      Read &rarr;
                    </span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
