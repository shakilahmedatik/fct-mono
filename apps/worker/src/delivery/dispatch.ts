import { db, recordAuditLog, schema } from "@repo/db";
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
  userId?: string | null;
  subscriberId?: string | null;
  recipientEmail?: string | null;
  channel: DeliveryChannel;
  status: "sent" | "failed" | "skipped";
  messageId?: string | null;
  errorMessage?: string | null;
  deliveredAt?: Date | null;
}): Promise<void> {
  const now = new Date();
  const target = params.subscriberId
    ? [
        schema.deliveryAttempts.digestId,
        schema.deliveryAttempts.subscriberId,
        schema.deliveryAttempts.channel,
      ]
    : [
        schema.deliveryAttempts.digestId,
        schema.deliveryAttempts.userId,
        schema.deliveryAttempts.channel,
      ];

  await db
    .insert(schema.deliveryAttempts)
    .values({
      id: crypto.randomUUID(),
      digestId: params.digestId,
      userId: params.userId ?? null,
      subscriberId: params.subscriberId ?? null,
      recipientEmail: params.recipientEmail ?? null,
      channel: params.channel,
      status: params.status,
      messageId: params.messageId ?? null,
      errorMessage: params.errorMessage ?? null,
      deliveredAt: params.deliveredAt ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target,
      set: {
        recipientEmail: params.recipientEmail ?? null,
        status: params.status,
        messageId: params.messageId ?? null,
        errorMessage: params.errorMessage ?? null,
        deliveredAt: params.deliveredAt ?? null,
        updatedAt: now,
      },
    });
}

async function syncAudioBriefDeliverySummary(
  digestId: string,
  lastMessageId?: string | null,
): Promise<void> {
  const sentRows = await db
    .select({ channel: schema.deliveryAttempts.channel })
    .from(schema.deliveryAttempts)
    .where(
      and(
        eq(schema.deliveryAttempts.digestId, digestId),
        eq(schema.deliveryAttempts.status, "sent"),
      ),
    );

  const uniqueChannels = Array.from(new Set(sentRows.map((row) => row.channel))).sort();
  if (uniqueChannels.length === 0) return;

  await db
    .update(schema.audioBriefs)
    .set({
      deliveryChannel: uniqueChannels.join(", "),
      deliveryStatus: "sent",
      ...(lastMessageId ? { deliveryMessageId: lastMessageId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.audioBriefs.digestId, digestId));
}

async function loadDigestDeliveryContext(digestId: string) {
  const digest = await db.query.digests.findFirst({
    where: eq(schema.digests.id, digestId),
    with: {
      items: {
        orderBy: [asc(schema.digestItems.position)],
      },
      audioBrief: true,
    },
  });

  if (!digest) return null;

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

  return {
    digest,
    deliveryItems: digest.items.map((i) => ({
      title: i.title,
      url: i.url,
      source: i.source,
      summary: i.summary,
      whyItMatters: i.whyItMatters,
    })),
    blogUrl: matchingBlogPost?.slug
      ? `${webBase}/blog/${matchingBlogPost.slug}`
      : `${webBase}/blog`,
    dashboardUrl: `${appBase}/dashboard`,
    audioUrl: digest.audioBrief?.status === "ready" ? digest.audioBrief.audioUrl : undefined,
    durationSec: digest.audioBrief?.durationSec ?? 180,
  };
}

async function ensureUserEmailUnsubscribeUrl(
  userId: string,
  userEmail: string,
  preference: typeof schema.userPreferences.$inferSelect | null | undefined,
): Promise<string> {
  const subscriber = await db.query.newsletterSubscribers.findFirst({
    where: eq(schema.newsletterSubscribers.email, userEmail.toLowerCase()),
    columns: { unsubscribeToken: true },
  });
  if (subscriber?.unsubscribeToken) {
    return buildUnsubscribeUrl(subscriber.unsubscribeToken);
  }

  if (preference?.emailUnsubscribeToken) {
    return buildUnsubscribeUrl(preference.emailUnsubscribeToken);
  }

  const token = crypto.randomUUID();
  if (preference) {
    await db
      .update(schema.userPreferences)
      .set({ emailUnsubscribeToken: token, updatedAt: new Date() })
      .where(eq(schema.userPreferences.id, preference.id));
  } else {
    await db
      .insert(schema.userPreferences)
      .values({
        id: crypto.randomUUID(),
        userId,
        emailDigest: true,
        emailUnsubscribeToken: token,
      })
      .onConflictDoUpdate({
        target: schema.userPreferences.userId,
        set: { emailUnsubscribeToken: token, updatedAt: new Date() },
      });
  }
  return buildUnsubscribeUrl(token);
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

  const context = await loadDigestDeliveryContext(digestId);

  if (!context) {
    workerLogger.error({ digestId }, "Digest not found for delivery");
    return { delivered: false, reason: "digest_not_found" };
  }

  const { digest, deliveryItems, blogUrl, dashboardUrl, audioUrl, durationSec } = context;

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
    const unsubscribeUrl = await ensureUserEmailUnsubscribeUrl(
      user.id,
      user.email,
      user.preference,
    );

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
      recipientEmail: channel === "email" ? user.email : null,
      channel,
      status: "sent",
      messageId: result.messageId ?? null,
      deliveredAt,
    });

    await db
      .update(schema.digests)
      .set({ status: "delivered", deliveredAt })
      .where(eq(schema.digests.id, digestId));

    await syncAudioBriefDeliverySummary(digestId, result.messageId);

    workerLogger.info(
      { userId, digestId, channel, messageId: result.messageId },
      "Briefing delivered successfully.",
    );

    return { delivered: true, messageId: result.messageId };
  }

  await upsertDeliveryAttempt({
    digestId,
    userId,
    recipientEmail: channel === "email" ? user.email : null,
    channel,
    status: "failed",
    errorMessage: result.errorMessage || `${channel} dispatch failed`,
  });

  await recordAuditLog({
    actorId: userId,
    actorEmail: user.email,
    actorRole: user.role,
    category: "delivery",
    action: "delivery.failed",
    targetType: "digest",
    targetId: digestId,
    summary: `${channel} delivery failed for ${user.email}: ${result.errorMessage || "dispatch error"}`,
    metadata: {
      channel,
      errorCode: result.errorCode ?? null,
      isPermanentFailure: Boolean(result.isPermanentFailure),
    },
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

  if (user.preference) {
    await db
      .update(schema.userPreferences)
      .set(
        channel === "email"
          ? { emailDigest: false, updatedAt: new Date() }
          : { channelEnabled: false, updatedAt: new Date() },
      )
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

export async function deliverDigestToNewsletterSubscriber(params: {
  digestId: string;
  subscriberId: string;
}): Promise<DeliverySuccessResult | DeliverySkippedResult> {
  const { digestId, subscriberId } = params;

  const existingAttempt = await db.query.deliveryAttempts.findFirst({
    where: and(
      eq(schema.deliveryAttempts.digestId, digestId),
      eq(schema.deliveryAttempts.subscriberId, subscriberId),
      eq(schema.deliveryAttempts.channel, "email"),
    ),
  });

  if (existingAttempt?.status === "sent") {
    return { delivered: false, reason: "already_delivered" };
  }

  const subscriber = await db.query.newsletterSubscribers.findFirst({
    where: eq(schema.newsletterSubscribers.id, subscriberId),
  });

  if (subscriber?.status !== "active") {
    return { delivered: false, reason: "user_not_found" };
  }

  const context = await loadDigestDeliveryContext(digestId);
  if (!context) {
    return { delivered: false, reason: "digest_not_found" };
  }

  const { digest, deliveryItems, audioUrl, durationSec } = context;
  const unsubscribeUrl = buildUnsubscribeUrl(subscriber.unsubscribeToken);

  const result = await emailDelivery.sendAudio({
    recipientId: subscriber.email,
    recipientName: "Subscriber",
    audioUrl,
    durationSec,
    title: digest.title || "First Cup Tech — Morning Brief & Audio Digest",
    caption: "Good morning. Here is your daily First Cup Tech engineering briefing:",
    items: deliveryItems,
    digestId,
    userId: subscriber.id,
    unsubscribeUrl,
  });

  if (result.success) {
    const deliveredAt = new Date();
    await upsertDeliveryAttempt({
      digestId,
      subscriberId: subscriber.id,
      recipientEmail: subscriber.email,
      channel: "email",
      status: "sent",
      messageId: result.messageId ?? null,
      deliveredAt,
    });

    await db
      .update(schema.newsletterSubscribers)
      .set({ lastEmailedAt: deliveredAt })
      .where(eq(schema.newsletterSubscribers.id, subscriber.id));

    await db
      .update(schema.digests)
      .set({ status: "delivered", deliveredAt })
      .where(eq(schema.digests.id, digestId));

    await syncAudioBriefDeliverySummary(digestId, result.messageId);

    workerLogger.info(
      {
        subscriberId: subscriber.id,
        email: subscriber.email,
        digestId,
        messageId: result.messageId,
      },
      "Newsletter briefing delivered successfully.",
    );

    return { delivered: true, messageId: result.messageId };
  }

  await upsertDeliveryAttempt({
    digestId,
    subscriberId: subscriber.id,
    recipientEmail: subscriber.email,
    channel: "email",
    status: "failed",
    errorMessage: result.errorMessage || "email dispatch failed",
  });

  await recordAuditLog({
    actorEmail: subscriber.email,
    actorRole: "newsletter",
    category: "delivery",
    action: "delivery.failed",
    targetType: "digest",
    targetId: digestId,
    summary: `Newsletter email delivery failed for ${subscriber.email}: ${result.errorMessage || "dispatch error"}`,
    metadata: {
      channel: "email",
      subscriberId: subscriber.id,
      errorCode: result.errorCode ?? null,
      isPermanentFailure: Boolean(result.isPermanentFailure),
    },
  });

  if (result.isPermanentFailure) {
    await db
      .update(schema.newsletterSubscribers)
      .set({ status: "unsubscribed" })
      .where(eq(schema.newsletterSubscribers.id, subscriber.id));

    return {
      delivered: false,
      reason: "permanent_failure",
      error: result.errorMessage,
      errorCode: result.errorCode,
    };
  }

  throw new TransientDeliveryError({
    channel: "email",
    digestId,
    userId: subscriber.id,
    message: result.errorMessage || "email dispatch failed",
    errorCode: result.errorCode,
    statusCode: result.statusCode,
  });
}
