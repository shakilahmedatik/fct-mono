import {
  type AIProviderConfig,
  type AIProviderId,
  aiConfigStorage,
  getAIConfigForProvider,
} from "@repo/pipeline";
import { type Job, Worker } from "bullmq";
import { recordPipelineRun } from "../lib/health";
import { workerLogger } from "../lib/logger";
import { QUEUES } from "../lib/queues";
import { redisConnection } from "../lib/redis";
import { runAutonomousPipeline } from "../pipeline/orchestrator";

/**
 * The job payload may contain an `AIProviderConfig` with an API key. Only an
 * allow-listed projection is ever logged — never the raw payload.
 */
function toLoggableJobData(data: {
  userId?: string;
  type?: "cron" | "admin" | "manual";
  force?: boolean;
  aiConfig?: AIProviderConfig;
}): Record<string, unknown> {
  return {
    userId: data.userId ?? null,
    type: data.type ?? null,
    force: data.force ?? false,
    hasAiConfig: Boolean(data.aiConfig),
  };
}

export function createDigestPipelineWorker() {
  const worker = new Worker(
    QUEUES.DIGEST_PIPELINE,
    async (
      job: Job<{
        userId?: string;
        type?: "cron" | "admin" | "manual";
        force?: boolean;
        aiConfig?: AIProviderConfig;
      }>,
    ) => {
      workerLogger.info(
        { jobId: job.id, ...toLoggableJobData(job.data) },
        "Starting autonomous pipeline execution job...",
      );

      const run = () =>
        runAutonomousPipeline({
          triggerSource:
            job.data.type === "admin" || job.data.type === "manual" ? job.data.type : "cron",
          userId: job.data.userId,
        });

      // Re-hydrate the provider's API key from the worker environment.
      // Jobs enqueued from the playground omit `apiKey` to avoid storing secrets in Redis.
      let aiConfig = job.data.aiConfig;
      if (aiConfig && !aiConfig.apiKey && aiConfig.id) {
        try {
          const resolved = await getAIConfigForProvider(aiConfig.id as AIProviderId);
          aiConfig = {
            ...resolved,
            ...aiConfig,
            apiKey: resolved.apiKey,
          };
        } catch {
          // Fall back to aiConfig as-is if resolution fails
        }
      }

      const report = aiConfig ? await aiConfigStorage.run(aiConfig, run) : await run();

      if (!report.success) {
        throw new Error(`Pipeline execution failed: ${report.errors.join("; ")}`);
      }

      // The readiness probe reports how long ago the last pipeline run was.
      await recordPipelineRun();

      return report;
    },
    {
      connection: redisConnection,
      concurrency: 2,
    },
  );

  worker.on("completed", (job, result) => {
    workerLogger.info({ jobId: job.id, result }, "Digest pipeline job completed successfully");
  });

  worker.on("failed", (job, err) => {
    workerLogger.error({ jobId: job?.id, err: err.message }, "Digest pipeline job failed");
  });

  return worker;
}
