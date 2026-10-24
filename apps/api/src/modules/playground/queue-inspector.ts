// =============================================================================
// BullMQ Queue Inspector — Dashboard data for playground
// =============================================================================

import type { Queue } from "bullmq";
import { QUEUE_NAMES, queues as sharedQueues } from "../../lib/queue-client";

/**
 * A single set of Queue instances is shared with the rest of the API.
 *
 * Previously this module instantiated its own four Queue objects, so the same
 * four queue names existed as two independent sets — two sources of truth,
 * and nothing was ever closed on shutdown.
 */
const queues: Queue[] = [
  sharedQueues.digest,
  sharedQueues.audio,
  sharedQueues.telegram,
  sharedQueues.email,
];

export const KNOWN_QUEUE_NAMES = Object.values(QUEUE_NAMES);

export interface QueueStatus {
  name: string;
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: number;
}

export interface QueueJob {
  id: string;
  name: string;
  /**
   * Allowlisted diagnostic fields only — never the raw job payload.
   *
   * See {@link projectJobData}.
   */
  data: Record<string, unknown>;
  status: string;
  attemptsMade: number;
  timestamp: number;
  processedOn?: number;
  finishedOn?: number;
  /** Redacted failure summary — never the upstream message verbatim. */
  failedReason?: string;
}

/**
 * Job payload fields that are safe to publish to the playground dashboard.
 *
 * Every one of these is an identifier, a date or a non-secret configuration
 * name. Anything not listed here is dropped, so a future job that starts
 * carrying an `aiConfig`, an access token or a raw request body cannot leak by
 * default — the allowlist fails closed.
 */
const SAFE_JOB_DATA_KEYS = [
  "userId",
  "digestId",
  "digestDate",
  "type",
  "sourceSessionId",
  "providerId",
  "model",
] as const;

type SafeJobDataKey = (typeof SAFE_JOB_DATA_KEYS)[number];

/**
 * Shapes that must never be echoed, even under an allowlisted key.
 *
 * The allowlist above is the primary control; this is the backstop that
 * guarantees the acceptance criterion "no secret ever appears in a response"
 * even if a caller-managed value is ever persisted under one of those keys.
 */
const SECRET_PATTERNS: RegExp[] = [
  // OpenAI / Anthropic style keys, and bare long random tokens.
  /\bsk-[A-Za-z0-9_-]{12,}/,
  /\bAIza[A-Za-z0-9_-]{10,}/,
  // JWTs.
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  // Anything that names a credential, with or without its value.
  /\b(api[-_]?key|apikey|authorization|bearer|password|secret|token)\b/i,
];

/** Any run of token-ish characters long enough to be a credential. */
const LONG_TOKEN_PATTERN = /[A-Za-z0-9_-]{32,}/;

export function looksLikeSecret(value: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(value)) || LONG_TOKEN_PATTERN.test(value);
}

function isSafeScalar(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

/**
 * Build the job payload projection that is safe to return over HTTP.
 *
 * The queue payload used to be returned verbatim, which meant every secret
 * written into a BullMQ job — the LLM provider `apiKey`, most importantly —
 * was serialised into Redis and then handed straight to the browser by
 * `GET /admin/playground/queues/:name/jobs`. Only the allowlisted scalar fields
 * survive, and each one is still screened so nothing key-shaped escapes.
 */
export function projectJobData(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};

  const record = data as Record<string, unknown>;
  const projected: Record<string, unknown> = {};

  for (const key of SAFE_JOB_DATA_KEYS) {
    const value = record[key];
    // Objects and arrays are dropped even under an allowlisted key: today they
    // are never needed for diagnostics, and a nested object is exactly where a
    // `aiConfig` would hide.
    if (!isSafeScalar(value)) continue;
    if (typeof value === "string" && looksLikeSecret(value)) continue;
    projected[key as SafeJobDataKey] = value;
  }

  return projected;
}

const MAX_FAILED_REASON_LENGTH = 200;

/**
 * Reduce an upstream failure message to a short, non-revealing summary.
 *
 * `failedReason` is whatever the worker threw, so it routinely embeds upstream
 * request URLs, SDK request headers and provider error payloads — all of which
 * can carry an API key in a query string. URLs and token-shaped runs are
 * stripped and the remainder is truncated; anything still suspicious collapses
 * to a generic message rather than being guessed at.
 */
export function redactFailedReason(reason: unknown): string | undefined {
  if (typeof reason !== "string" || reason.trim().length === 0) return undefined;

  const withoutUrls = reason.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[redacted-url]");
  const withoutTokens = withoutUrls.replace(LONG_TOKEN_PATTERN, "[redacted]");

  if (SECRET_PATTERNS.some((pattern) => pattern.test(withoutTokens))) {
    return "Job failed";
  }

  const summary = withoutTokens.replace(/\s+/g, " ").trim();
  if (summary.length === 0) return undefined;

  return summary.length > MAX_FAILED_REASON_LENGTH
    ? `${summary.slice(0, MAX_FAILED_REASON_LENGTH)}…`
    : summary;
}

export async function getAllQueueStatuses(): Promise<QueueStatus[]> {
  const statuses: QueueStatus[] = [];

  for (const queue of queues) {
    try {
      const counts = await queue.getJobCounts(
        "waiting",
        "active",
        "completed",
        "failed",
        "delayed",
      );
      statuses.push({
        name: queue.name,
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        completed: counts.completed ?? 0,
        failed: counts.failed ?? 0,
        delayed: counts.delayed ?? 0,
        paused: 0,
      });
    } catch {
      statuses.push({
        name: queue.name,
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        paused: 0,
      });
    }
  }

  return statuses;
}

export async function getQueueJobs(
  queueName: string,
  status: "waiting" | "active" | "completed" | "failed" | "delayed" = "completed",
  limit = 20,
): Promise<QueueJob[]> {
  const queue = queues.find((q) => q.name === queueName);
  if (!queue) return [];

  try {
    const jobs = await queue.getJobs([status], 0, limit - 1);
    return jobs.map((job) => ({
      id: job.id || "",
      name: job.name,
      // Never `job.data` — see projectJobData.
      data: projectJobData(job.data),
      status,
      attemptsMade: job.attemptsMade,
      timestamp: job.timestamp,
      processedOn: job.processedOn,
      finishedOn: job.finishedOn,
      failedReason: redactFailedReason(job.failedReason),
    }));
  } catch {
    return [];
  }
}

export async function retryFailedJob(queueName: string, jobId: string): Promise<boolean> {
  const queue = queues.find((q) => q.name === queueName);
  if (!queue) return false;

  try {
    const job = await queue.getJob(jobId);
    if (job) {
      await job.retry();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function cleanQueue(
  queueName: string,
  status: "completed" | "failed" = "completed",
  age = 3600000,
): Promise<number> {
  const queue = queues.find((q) => q.name === queueName);
  if (!queue) return 0;

  try {
    const removed = await queue.clean(age, 100, status);
    return removed.length;
  } catch {
    return 0;
  }
}
