import { db, schema } from "@repo/db";
import { type Job, Worker } from "bullmq";
import { asc, eq } from "drizzle-orm";
import { telegramDelivery } from "../delivery";
import { ensureAudioReady, isAlreadyDelivered, TransientDeliveryError } from "../delivery/guards";
import type {
  DeliveryChannel,
  DeliverySkippedResult,
  DeliverySuccessResult,
} from "../delivery/types";
import { workerLogger } from "../lib/logger";
import { QUEUES } from "../lib/queues";
import { redisConnection } from "../lib/redis";

/**
 * The lock has to outlive the worst case job duration. Telegram requests are
 * aborted after 10 seconds, a fallback upload can take another 10 seconds and
 * the database round trips add a few more — 120 seconds leaves a wide margin
 * over BullMQ's 30 second default. A shorter lock makes BullMQ declare the
 * job stalled and run it a second time, which sends the briefing twice.
 */
const DELIVERY_LOCK_DURATION_MS = 120_000;

export function createTelegramDeliveryWorker() {
  const worker = new Worker(
    QUEUES.TELEGRAM_DELIVERY,
    async (job: Job<{ digestId: string; userId: string; channel?: DeliveryChannel }>) => {
      const { digestId, userId } = job.data;
      const channel: DeliveryChannel = job.data.channel ?? "telegram";

      // BullMQ counts the running attempt, so the last one is
      // `attemptsMade + 1 === attempts`. Used to decide between "wait for the
      // audio" and "send the text digest now".
      const maxAttempts = job.opts.attempts ?? 1;
      const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

      workerLogger.info(
        { jobId: job.id, digestId, userId, channel, isFinalAttempt },
        "Processing Telegram briefing dispatch...",
      );

      const user = await db.query.users.findFirst({
        where: eq(schema.users.id, userId),
        with: { preference: true },
      });

      // The user row is gone: the job is orphaned and re-running it cannot
      // produce a recipient. Reported as a skip, never retried.
      if (!user) {
        workerLogger.warn({ userId }, "User not found for Telegram delivery");
        return { delivered: false, reason: "user_not_found" } satisfies DeliverySkippedResult;
      }

      const digest = await db.query.digests.findFirst({
        where: eq(schema.digests.id, digestId),
        with: {
          items: {
            orderBy: [asc(schema.digestItems.position)],
          },
          audioBrief: true,
        },
      });

      if (!digest) {
        workerLogger.error({ digestId }, "Digest not found for Telegram delivery");
        return { delivered: false, reason: "digest_not_found" } satisfies DeliverySkippedResult;
      }

      // Pre-send guard: this (digest, channel) was already delivered.
      if (isAlreadyDelivered(digest.audioBrief, channel)) {
        workerLogger.info(
          { userId, digestId, channel },
          "Telegram delivery skipped — the briefing was already sent",
        );
        return { delivered: false, reason: "already_delivered" } satisfies DeliverySkippedResult;
      }

      // No chat id is a state of the *recipient*, not a fault of the send:
      // connecting the bot cannot be fixed by retrying. Returned, not thrown.
      if (!user.telegramChatId) {
        workerLogger.warn(
          { userId },
          "User does not have Telegram chat ID connected. Skipping delivery.",
        );

        // The audio brief row is *not* touched here: a skipped delivery must
        // not overwrite the delivery state of the channel that is used.
        return { delivered: false, reason: "no_chat_id" } satisfies DeliverySkippedResult;
      }

      // The briefing may only be sent once the audio exists. While the audio
      // job is still running the delivery job fails with a retryable error
      // and BullMQ retries it with a backoff. On the final attempt the text
      // digest is sent instead so the briefing is never silently dropped.
      ensureAudioReady(digest.audioBrief, {
        audioEnabled: user.preference?.audioEnabled !== false,
        digestId,
        isFinalAttempt,
      });

      const deliveryItems = digest.items.map((i) => ({
        title: i.title,
        url: i.url,
        source: i.source,
        summary: i.summary,
        whyItMatters: i.whyItMatters,
      }));

      const payload = {
        recipientId: user.telegramChatId,
        recipientName: user.name,
        // Only a `ready` brief has audio worth linking to. A brief that is
        // still pending — or failed — must not advertise an audio URL that
        // does not exist or that 403s.
        audioUrl: digest.audioBrief?.status === "ready" ? digest.audioBrief.audioUrl : undefined,
        durationSec: digest.audioBrief?.durationSec ?? 180,
        title: digest.title || "First Cup Tech — Morning Brief",
        caption: digest.audioBrief?.script || undefined,
        items: deliveryItems,
        digestId,
        userId,
      };

      const result = await telegramDelivery.sendAudio(payload);

      if (result.success) {
        await db
          .update(schema.digests)
          .set({ status: "delivered", deliveredAt: new Date() })
          .where(eq(schema.digests.id, digestId));

        await db
          .update(schema.audioBriefs)
          .set({
            deliveryChannel: channel,
            deliveryStatus: "sent",
            deliveryMessageId: result.messageId,
            errorMessage: null,
            updatedAt: new Date(),
          })
          .where(eq(schema.audioBriefs.digestId, digestId));

        workerLogger.info(
          { userId, chatId: user.telegramChatId, messageId: result.messageId },
          "Telegram briefing delivered successfully.",
        );

        return { delivered: true, messageId: result.messageId } satisfies DeliverySuccessResult;
      }

      await db
        .update(schema.audioBriefs)
        .set({
          deliveryChannel: channel,
          deliveryStatus: "failed",
          errorMessage: result.errorMessage || "Telegram dispatch failed",
          updatedAt: new Date(),
        })
        .where(eq(schema.audioBriefs.digestId, digestId));

      // A transient failure (5xx, 429, timeout, DNS) is THROWN so BullMQ
      // retries it with the configured backoff. Returning here would mark the
      // job COMPLETED, and the briefing would be gone with a green log line.
      if (!result.isPermanentFailure) {
        workerLogger.warn(
          {
            userId,
            digestId,
            attempt: job.attemptsMade + 1,
            of: maxAttempts,
            error: result.errorMessage,
          },
          "Telegram briefing delivery failed transiently — BullMQ will retry it",
        );

        throw new TransientDeliveryError({
          channel,
          digestId,
          userId,
          message: result.errorMessage || "Telegram dispatch failed",
          errorCode: result.errorCode,
          statusCode: result.statusCode,
        });
      }

      // Permanent: the bot was blocked, the chat no longer exists. Retrying
      // cannot change that, so the job completes with an explicit reason.
      workerLogger.error(
        { userId, digestId, error: result.errorMessage, errorCode: result.errorCode },
        "Permanent Telegram failure — the briefing was not sent and will not be retried",
      );

      return {
        delivered: false,
        reason: "permanent_failure",
        error: result.errorMessage,
        errorCode: result.errorCode,
      } satisfies DeliverySkippedResult;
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
