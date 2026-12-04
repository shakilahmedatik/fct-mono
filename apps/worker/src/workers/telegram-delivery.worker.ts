import { type Job, Worker } from "bullmq";
import { deliverDigestToUser } from "../delivery/dispatch";
import type { DeliveryChannel } from "../delivery/types";
import { workerLogger } from "../lib/logger";
import { QUEUES } from "../lib/queues";
import { redisConnection } from "../lib/redis";

const DELIVERY_LOCK_DURATION_MS = 120_000;

export function createTelegramDeliveryWorker() {
  const worker = new Worker(
    QUEUES.TELEGRAM_DELIVERY,
    async (job: Job<{ digestId: string; userId: string; channel?: DeliveryChannel }>) => {
      const { digestId, userId } = job.data;
      const channel: DeliveryChannel = job.data.channel ?? "telegram";
      const maxAttempts = job.opts.attempts ?? 1;
      const attemptNumber = job.attemptsMade + 1;
      const isFinalAttempt = attemptNumber >= maxAttempts;

      workerLogger.info(
        { jobId: job.id, digestId, userId, channel, isFinalAttempt },
        "Processing Telegram briefing dispatch...",
      );

      return deliverDigestToUser({
        digestId,
        userId,
        channel,
        isFinalAttempt,
        attemptNumber,
        maxAttempts,
      });
    },
    {
      connection: redisConnection,
      concurrency: 5,
      lockDuration: DELIVERY_LOCK_DURATION_MS,
    },
  );

  worker.on("failed", (job, err) => {
    workerLogger.error({ jobId: job?.id, err: err.message }, "Telegram delivery worker job failed");
  });

  return worker;
}
