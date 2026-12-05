import { db, schema } from "@repo/db";
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { workerLogger } from "../lib/logger";
import { ensureAudioReady, TransientDeliveryError } from "./guards";
import { emailDelivery, telegramDelivery } from "./index";
import type {
  DeliveryChannel,
  DeliveryResult,
  DeliverySkippedResult,
  DeliverySuccessResult,
} from "./types";

function buildUnsubscribeUrl(token: string): string {
  const base = (process.env.UNSUBSCRIBE_URL_BASE || "https://firstcup.tech/unsubscribe").replace(
    /\/$/,
    "",
  );
  return `${base}?token=${encodeURIComponent(token)}`;
}

async function upsertDeliveryAttempt(params: {
  digestId: string;
  userId: string;
  channel: DeliveryChannel;
  status: "sent" | "failed" | "skipped";
  messageId?: string | null;
  errorMessage?: string | null;
  deliveredAt?: Date | null;
}): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.deliveryAttempts)
    .values({
      id: crypto.randomUUID(),
      digestId: params.digestId,
      userId: params.userId,
      channel: params.channel,
      status: params.status,
      messageId: params.messageId ?? null,
      errorMessage: params.errorMessage ?? null,
      deliveredAt: params.deliveredAt ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        schema.deliveryAttempts.digestId,
        schema.deliveryAttempts.userId,
        schema.deliveryAttempts.channel,
      ],
      set: {
        status: params.status,
        messageId: params.messageId ?? null,
        errorMessage: params.errorMessage ?? null,
        deliveredAt: params.deliveredAt ?? null,
        updatedAt: now,
      },
    });
}

export async function deliverDigestToUser(params: {
  digestId: string;
  userId: string;
  channel: DeliveryChannel;
  isFinalAttempt: boolean;
  attemptNumber?: number;
  maxAttempts?: number;
  skipAudioWait?: boolean;
}): Promise<DeliverySuccessResult | DeliverySkippedResult> {
  const { digestId, userId, channel, isFinalAttempt, attemptNumber = 1, maxAttempts = 1 } = params;

  const existingAttempt = await db.query.deliveryAttempts.findFirst({
    where: and(
      eq(schema.deliveryAttempts.digestId, digestId),
      eq(schema.deliveryAttempts.userId, userId),
      eq(schema.deliveryAttempts.channel, channel),
    ),
  });

  if (existingAttempt?.status === "sent") {
    workerLogger.info(
      { userId, digestId, channel },
      "Delivery skipped — this recipient already received the briefing on this channel",
    );
    return { delivered: false, reason: "already_delivered" };
  }

  const user = await db.query.users.findFirst({
    where: eq(schema.users.id, userId),
    with: { preference: true },
  });

  if (!user) {
    workerLogger.warn({ userId }, "User not found for delivery");
    return { delivered: false, reason: "user_not_found" };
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
    workerLogger.error({ digestId }, "Digest not found for delivery");
    return { delivered: false, reason: "digest_not_found" };
  }

  if (channel === "telegram" && !user.telegramChatId) {
    workerLogger.warn({ userId }, "User does not have Telegram chat ID connected. Skipping.");
    await upsertDeliveryAttempt({
      digestId,
      userId,
      channel,
      status: "skipped",
      errorMessage: "No Telegram chat ID connected",
    });
    return { delivered: false, reason: "no_chat_id" };
  }

  if (channel === "email" && !user.email) {
    workerLogger.warn({ userId }, "User has no email address. Skipping.");
    await upsertDeliveryAttempt({
      digestId,
      userId,
      channel,
      status: "skipped",
      errorMessage: "No email address",
    });
    return { delivered: false, reason: "no_email" };
  }

  if (!params.skipAudioWait) {
    ensureAudioReady(digest.audioBrief, {
      audioEnabled: user.preference?.audioEnabled !== false,
      digestId,
      isFinalAttempt,
    });
  }

  const deliveryItems = digest.items.map((i) => ({
    title: i.title,
    url: i.url,
    source: i.source,
    summary: i.summary,
    whyItMatters: i.whyItMatters,
  }));

  const webBase = (
    process.env.WEB_URL ||
    process.env.NEXT_PUBLIC_WEB_URL ||
    "https://firstcup.tech"
  ).replace(/\/+$/, "");
  const appBase = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://app.firstcup.tech"
  ).replace(/\/+$/, "");

  const dayStart = new Date(digest.digestDate);
  dayStart.setUTCHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

  const matchingBlogPost = await db.query.blogPosts.findFirst({
    where: and(gte(schema.blogPosts.digestDate, dayStart), lt(schema.blogPosts.digestDate, dayEnd)),
    orderBy: [desc(schema.blogPosts.publishedAt)],
    columns: { slug: true },
  });

  const blogUrl = matchingBlogPost?.slug
    ? `${webBase}/blog/${matchingBlogPost.slug}`
    : `${webBase}/blog`;
  const dashboardUrl = `${appBase}/dashboard`;

  const audioUrl = digest.audioBrief?.status === "ready" ? digest.audioBrief.audioUrl : undefined;
  const durationSec = digest.audioBrief?.durationSec ?? 180;

  let result: DeliveryResult;
  if (channel === "telegram") {
    result = await telegramDelivery.sendAudio({
      recipientId: user.telegramChatId!,
      recipientName: user.name,
      audioUrl,
      durationSec,
      title: digest.title || "First Cup Tech — Morning Brief",
      caption: digest.audioBrief?.script || undefined,
      items: deliveryItems,
      digestId,
      userId,
      blogUrl,
      dashboardUrl,
    });
  } else {
    let unsubscribeUrl: string | null = null;
    const subscriber = await db.query.newsletterSubscribers.findFirst({
      where: eq(schema.newsletterSubscribers.email, user.email.toLowerCase()),
    });
    if (subscriber?.unsubscribeToken) {
      unsubscribeUrl = buildUnsubscribeUrl(subscriber.unsubscribeToken);
    }

    result = await emailDelivery.sendAudio({
      recipientId: user.email,
      recipientName: user.name,
      audioUrl,
      durationSec,
      title: digest.title || "First Cup Tech — Morning Brief & Audio Digest",
      caption: `Good morning ${user.name}. Here is your daily engineering briefing for today:`,
      items: deliveryItems,
      digestId,
      userId,
      unsubscribeUrl,
    });
  }

  if (result.success) {
    const deliveredAt = new Date();
    await upsertDeliveryAttempt({
      digestId,
      userId,
      channel,
      status: "sent",
      messageId: result.messageId ?? null,
      deliveredAt,
    });

    await db
      .update(schema.digests)
      .set({ status: "delivered", deliveredAt })
      .where(eq(schema.digests.id, digestId));

    workerLogger.info(
      { userId, digestId, channel, messageId: result.messageId },
      "Briefing delivered successfully.",
    );

    return { delivered: true, messageId: result.messageId };
  }

  await upsertDeliveryAttempt({
    digestId,
    userId,
    channel,
    status: "failed",
    errorMessage: result.errorMessage || `${channel} dispatch failed`,
  });

  if (!result.isPermanentFailure) {
    workerLogger.warn(
      {
        userId,
        digestId,
        channel,
        attempt: attemptNumber,
        of: maxAttempts,
        error: result.errorMessage,
      },
      "Briefing delivery failed transiently",
    );

    throw new TransientDeliveryError({
      channel,
      digestId,
      userId,
      message: result.errorMessage || `${channel} dispatch failed`,
      errorCode: result.errorCode,
      statusCode: result.statusCode,
    });
  }

  if (channel === "email" && user.preference) {
    await db
      .update(schema.userPreferences)
      .set({ channelEnabled: false, updatedAt: new Date() })
      .where(eq(schema.userPreferences.id, user.preference.id));
  }

  workerLogger.error(
    { userId, digestId, channel, error: result.errorMessage, errorCode: result.errorCode },
    "Permanent delivery failure — recipient will not be retried",
  );

  return {
    delivered: false,
    reason: "permanent_failure",
    error: result.errorMessage,
    errorCode: result.errorCode,
  };
}
