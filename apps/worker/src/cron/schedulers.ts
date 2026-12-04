import { workerLogger } from "../lib/logger";
import { digestQueue } from "../lib/queues";

const JOB_CLEANUP = {
  removeOnComplete: { age: 24 * 60 * 60, count: 100 },
  removeOnFail: { age: 7 * 24 * 60 * 60, count: 200 },
} as const;

/**
 * Default daily cron: 00:00 UTC (06:00 BST).
 *
 * Scheduled deliberately inside DeepSeek's off-peak UTC discount window
 * (avoiding weekday 01:00–04:00 UTC and 06:00–10:00 UTC peak pricing) while
 * ensuring the daily edition lands before morning coffee.
 */
const DEFAULT_DAILY_CRON = "0 0 * * *";

export async function setupJobSchedulers() {
  const dailyCron = process.env.DAILY_PIPELINE_CRON?.trim() || DEFAULT_DAILY_CRON;
  workerLogger.info({ dailyCron }, "Configuring BullMQ repeatable job schedulers...");

  await digestQueue.upsertJobScheduler(
    "daily-global-edition",
    { pattern: dailyCron },
    {
      name: "generate-digest",
      data: { type: "cron" },
      opts: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
        ...JOB_CLEANUP,
      },
    },
  );

  // Weekly Newsletter Digest on Mondays at 00:00 UTC (off-peak)
  await digestQueue.upsertJobScheduler(
    "weekly-newsletter-digest",
    { pattern: "0 0 * * 1" },
    {
      name: "generate-digest",
      data: { type: "cron" },
      opts: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
        ...JOB_CLEANUP,
      },
    },
  );

  workerLogger.info("Job schedulers configured successfully.");
}
