import { createHash } from "node:crypto";
import { generateCompletion } from "../ai";
import type { NormalizedSignal, RawSignal } from "../types";
import { logger } from "./logger";
import { fenceUntrusted, untrustedPreamble } from "./prompt-fence";

export function cleanUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    // Strip analytics/tracking params
    const trackingParams = [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "ref",
      "fbclid",
    ];
    for (const p of trackingParams) {
      url.searchParams.delete(p);
    }
    return url.toString().replace(/\/$/, "");
  } catch {
    return rawUrl;
  }
}

export function computeContentHash(title: string, url: string, summary: string | null): string {
  const hash = createHash("sha256");
  hash.update(title.toLowerCase().trim());
  hash.update("|");
  hash.update(url.toLowerCase().trim());
  if (summary) {
    hash.update("|");
    hash.update(summary.toLowerCase().trim());
  }
  return hash.digest("hex");
}

/**
 * Categories the classifier is allowed to return.
 *
 * Without this allowlist a model (or a prompt-injected feed) can invent
 * unbounded topic strings, and each distinct value becomes another bucket in
 * `primaryTopicFor`, silently defeating the per-topic diversity cap that keeps a
 * digest from being five variations of the same subject.
 */
const ALLOWED_TOPICS = new Set([
  "ai",
  "frontend",
  "backend",
  "database",
  "systems",
  "devops",
  "security",
  "design",
  "mobile",
  "networking",
  "typescript",
  "cloud",
  "data",
  "tools",
]);

/** Fallback when classification fails outright. */
const FALLBACK_TOPIC = "tech";

const TOPIC_KEYWORDS: Array<{ topic: string; pattern: RegExp }> = [
  {
    topic: "ai",
    pattern:
      /\b(ai|llm|llms|gpt|claude|gemini|deepseek|openai|anthropic|transformer|model|neural|rag|agent|inference|machine learning|ml|embedding|diffusion)\b/i,
  },
  {
    topic: "security",
    pattern:
      /\b(security|cve|vulnerability|exploit|breach|ransomware|malware|zero-day|auth|oauth|xss|ssrf|csrf|tls|encryption|pentest|phishing|backdoor)\b/i,
  },
  {
    topic: "systems",
    pattern:
      /\b(kernel|linux|rust|c\+\+|zig|golang|compiler|wasm|webassembly|distributed|consensus|raft|ebpf|memory|cpu|gpu|simd|concurrency|posix)\b/i,
  },
  {
    topic: "database",
    pattern:
      /\b(postgres|postgresql|sqlite|mysql|redis|valkey|duckdb|clickhouse|sql|database|index|b-tree|lsm|pgvector|drizzle|prisma)\b/i,
  },
  {
    topic: "devops",
    pattern:
      /\b(docker|kubernetes|k8s|terraform|ci\/cd|github actions|helm|prometheus|observability|otel|opentelemetry|container|deployment|sre)\b/i,
  },
  {
    topic: "cloud",
    pattern: /\b(aws|cloudflare|vercel|gcp|azure|s3|r2|serverless|workers|edge|cdn|lambda|vpc)\b/i,
  },
  {
    topic: "networking",
    pattern:
      /\b(http|http\/3|quic|tcp|udp|dns|bgp|tls|websocket|grpc|proxy|load balancer|nginx|envoy)\b/i,
  },
  {
    topic: "frontend",
    pattern:
      /\b(react|next\.js|nextjs|vue|svelte|css|tailwind|dom|browser|webpack|vite|ui|accessibility|a11y)\b/i,
  },
  {
    topic: "backend",
    pattern:
      /\b(api|rest|graphql|hono|express|fastapi|django|bun|node\.js|deno|microservice|queue|bullmq)\b/i,
  },
  {
    topic: "typescript",
    pattern: /\b(typescript|ts|javascript|js|ecmascript|zod|biome)\b/i,
  },
  {
    topic: "tools",
    pattern: /\b(cli|git|neovim|vscode|ide|linter|debugger|benchmark|sdk|open-source|github)\b/i,
  },
];

/**
 * Zero-cost deterministic topic classifier used during normalization so we
 * never burn N LLM calls across raw ingested items before filtering/clustering.
 */
export function inferTopicsDeterministically(
  title: string,
  summary: string | null,
  hints: string[] = [],
): string[] {
  const found: string[] = [];
  const add = (topic: string) => {
    const normalized = topic.trim().toLowerCase();
    if (ALLOWED_TOPICS.has(normalized) && !found.includes(normalized)) {
      found.push(normalized);
    }
  };

  for (const hint of hints) {
    add(hint);
  }

  const haystack = `${title} ${summary || ""}`;
  for (const { topic, pattern } of TOPIC_KEYWORDS) {
    if (found.length >= 3) break;
    if (pattern.test(haystack)) {
      add(topic);
    }
  }

  return found.length > 0 ? found.slice(0, 3) : [FALLBACK_TOPIC];
}

export async function extractTopics(
  title: string,
  summary: string | null,
  hints: string[] = [],
  options?: { useLlm?: boolean },
): Promise<string[]> {
  const deterministic = inferTopicsDeterministically(title, summary, hints);
  if (!options?.useLlm || deterministic[0] !== FALLBACK_TOPIC) {
    return deterministic;
  }

  const prompt = `${untrustedPreamble()}

Classify the following tech news item into 1 to 3 distinct categories (e.g., ai, frontend, backend, database, systems, devops, security, design, mobile, networking). Return ONLY a comma-separated list of lowercase topics.

${fenceUntrusted("Title", title)}
${fenceUntrusted("Summary", summary || "")}
${fenceUntrusted("Hints", hints.join(", "))}`;

  try {
    const response = await generateCompletion(
      prompt,
      "You are a strict technical classifier. You output nothing but comma-separated lowercase keywords.",
      { temperature: 0.1, maxTokens: 40 },
    );

    const topics = response
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      // Drop anything outside the allowlist, and cap the count.
      .filter((t) => ALLOWED_TOPICS.has(t))
      .slice(0, 3);

    return topics.length > 0 ? topics : deterministic;
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), title: title.slice(0, 80) },
      "Topic classification failed — falling back to deterministic topic",
    );
    return deterministic;
  }
}

export function calculateFreshnessScore(publishedAt: Date, now = new Date()): number {
  const diffHours = Math.max(0, (now.getTime() - publishedAt.getTime()) / (1000 * 60 * 60));
  // Half-life of 24 hours
  return Math.exp(-0.0288 * diffHours);
}

export function calculateEngagementScore(upvotes = 0, comments = 0): number {
  const raw = upvotes * 1.5 + comments * 2.0;
  // Logarithmic scaling normalized between 0.1 and 1.0
  if (raw <= 0) return 0.1;
  return Math.min(1.0, 0.1 + (Math.log10(raw + 1) / 3.0) * 0.9);
}

export async function normalizeSignals(
  rawSignals: RawSignal[],
  now = new Date(),
): Promise<NormalizedSignal[]> {
  const seenHashes = new Set<string>();
  const uniqueSignals = [];

  for (const signal of rawSignals) {
    if (!signal.title || !signal.url) continue;

    const cleanedUrl = cleanUrl(signal.url);
    const contentHash = computeContentHash(signal.title, cleanedUrl, signal.summary || null);

    if (seenHashes.has(contentHash)) continue;
    seenHashes.add(contentHash);

    uniqueSignals.push({ signal, cleanedUrl, contentHash });
  }

  const normalized: NormalizedSignal[] = [];
  const chunkSize = 15; // concurrency limit to avoid rate limits

  for (let i = 0; i < uniqueSignals.length; i += chunkSize) {
    const chunk = uniqueSignals.slice(i, i + chunkSize);

    const chunkResults = await Promise.all(
      chunk.map(async ({ signal, cleanedUrl, contentHash }) => {
        const publishedAt = signal.publishedAt
          ? typeof signal.publishedAt === "string"
            ? new Date(signal.publishedAt)
            : signal.publishedAt
          : now;

        const safeDate = Number.isNaN(publishedAt.getTime()) ? now : publishedAt;
        const freshnessScore = calculateFreshnessScore(safeDate, now);
        const engagementScore = calculateEngagementScore(signal.upvotes, signal.comments);

        const topics = inferTopicsDeterministically(
          signal.title,
          signal.summary || null,
          signal.topicHints,
        );

        return {
          id: crypto.randomUUID(),
          source: signal.source,
          sourceItemId: signal.sourceItemId,
          title: signal.title.trim(),
          url: cleanedUrl,
          summary: signal.summary?.trim() || null,
          publishedAt: safeDate,
          freshnessScore,
          engagementScore,
          topics,
          contentHash,
        };
      }),
    );

    normalized.push(...chunkResults);
  }

  return normalized;
}
