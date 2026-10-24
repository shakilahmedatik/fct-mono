import { db, schema } from "@repo/db";
import { and, eq, gte, lt } from "drizzle-orm";
import type { ClusteredStory } from "../types";
import { enqueueAudioJob, enqueueDeliveryJob, resolveDeliveryRoute } from "./delivery";
import { logger } from "./logger";
import { rankAndSelectStories } from "./rank";
import { generateDailyAudioScript } from "./synthesize";

export interface CohortProcessingResult {
  /** Users that passed the entitlement check. */
  usersEligible: number;
  /** Personal digests created during this run. */
  digestsCreated: number;
  /** Personal digests that already existed for this date and were reused. */
  digestsReused: number;
  /** Audio generation jobs that were really added to the queue. */
  audioJobsEnqueued: number;
  /** Delivery jobs that were really added to the queue. */
  deliveryJobsEnqueued: number;
  /** Users for whom no delivery channel could be resolved. */
  deliveriesSkipped: number;
  /**
   * One message per user that failed during this run.
   *
   * A per-user failure is isolated so the remaining subscribers are still
   * served, but it is never silent: the orchestrator reports these, and a run
   * that produced them is not `success: true`.
   */
  errors: string[];
}

export const MAX_AUDIO_SYNTHESES_PER_RUN = Number.parseInt(
  process.env.MAX_AUDIO_SYNTHESES_PER_RUN ?? "50",
  10,
);

/** Start of the UTC day of `date` — digests are unique per user and per day. */
function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export interface CohortProcessingOptions {
  /**
   * Marks the digests as degraded — for example when the source ingestion had
   * to fall back to curated seed data instead of real news.
   */
  degraded?: boolean;
  /**
   * When true, bypass the local delivery hour filter (e.g. for manual runs).
   */
  forceAllHours?: boolean;
}

/**
 * Determine if targetDate matches the user's configured delivery hour in their timezone.
 */
export function isUserDeliveryHour(
  targetDate: Date,
  timezone: string | null | undefined,
  deliveryHour: number | null | undefined,
): boolean {
  if (deliveryHour === null || deliveryHour === undefined) {
    return true;
  }
  const tz = timezone || "UTC";
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      hourCycle: "h23",
    });
    const currentLocalHour = Number.parseInt(formatter.format(targetDate), 10);
    return currentLocalHour === deliveryHour;
  } catch {
    return targetDate.getUTCHours() === deliveryHour;
  }
}

/**
 * Create the personalised digests of every entitled user and hand them over to
 * the delivery chain.
 *
 * Ordering matters: the (fallible) audio script generation happens *before*
 * any database write, and the digest + items + audio brief are written in a
 * single transaction. A failed generation therefore leaves no half written
 * digest behind, and a BullMQ retry does not create a second digest for the
 * same day.
 */
export async function processUserCohorts(
  allStories: ClusteredStory[],
  targetDate = new Date(),
  options?: CohortProcessingOptions,
): Promise<CohortProcessingResult> {
  const result: CohortProcessingResult = {
    usersEligible: 0,
    digestsCreated: 0,
    digestsReused: 0,
    audioJobsEnqueued: 0,
    deliveryJobsEnqueued: 0,
    deliveriesSkipped: 0,
    errors: [],
  };

  // Fetch active users with preferences
  const activeUsers = await db.query.users.findMany({
    with: {
      preference: true,
    },
  });

  if (activeUsers.length === 0) {
    logger.info("No users found for personalized cohort processing.");
    return result;
  }

  // Filter eligible Pro / Trial users whose delivery hour matches targetDate in their timezone.
  // `plan` carries the entitlement and `subscriptionStatus` says whether that
  // entitlement is live. Both have to hold: a free account that is nominally
  // "trialing" must not be served.
  const proUsers = activeUsers.filter(
    (u) =>
      u.plan === "PRO" &&
      (u.subscriptionStatus === "active" || u.subscriptionStatus === "trialing") &&
      (options?.forceAllHours
        ? true
        : isUserDeliveryHour(targetDate, u.preference?.timezone, u.preference?.deliveryHour)),
  );

  result.usersEligible = proUsers.length;

  logger.info(
    { totalUsers: activeUsers.length, eligibleUsers: proUsers.length },
    "Processing cohorts for entitled subscribers...",
  );

  const dayStart = startOfUtcDay(targetDate);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  /**
   * Shared across the whole cohort: `generateWhyItMatters` depends only on the
   * story, so the first user to need a story pays for it and everyone after
   * hits the memo. Without this, an N-user cohort spent N× the LLM budget on
   * identical answers.
   */
  const whyItMattersCache = new Map<string, string>();
  const synthesesTracker = { count: 0 };

  for (const user of proUsers) {
    /**
     * One user's failure must not abort the cohort.
     *
     * Both `rankAndSelectStories` and `generateDailyAudioScript` can throw after
     * exhausting their retries. Uncaught, that escaped this loop and every
     * remaining subscriber was silently never processed — a partial run that
     * still reported success.
     */
    try {
      await processCohortUser({
        user,
        allStories,
        targetDate,
        dayStart,
        dayEnd,
        options,
        whyItMattersCache,
        synthesesTracker,
        result,
      });
    } catch (error) {
      result.errors.push(
        `user ${user.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      logger.error(
        { err: error instanceof Error ? error.message : String(error), userId: user.id },
        "Cohort processing failed for one user — continuing with the rest of the cohort",
      );
    }
  }

  if (result.errors.length > 0) {
    logger.warn(
      { count: result.errors.length, total: proUsers.length },
      "Cohort completed with per-user failures",
    );
  }

  return result;
}

/** An entitled user plus their delivery preferences, as loaded from Postgres. */
type CohortUser = Awaited<
  ReturnType<typeof db.query.users.findMany<{ with: { preference: true } }>>
>[number];

interface CohortUserArgs {
  user: CohortUser;
  allStories: ClusteredStory[];
  targetDate: Date;
  dayStart: Date;
  dayEnd: Date;
  options?: CohortProcessingOptions;
  whyItMattersCache: Map<string, string>;
  synthesesTracker: { count: number };
  result: CohortProcessingResult;
}

/**
 * Build one user's personal digest and hand it to the delivery chain.
 *
 * Extracted from the cohort loop so the loop itself stays a thin
 * try/catch-and-continue wrapper, which is what keeps one subscriber's failure
 * from costing the rest of the cohort their briefing.
 */
async function processCohortUser({
  user,
  allStories,
  targetDate,
  dayStart,
  dayEnd,
  options,
  whyItMattersCache,
  synthesesTracker,
  result,
}: CohortUserArgs): Promise<void> {
  const preferredTopics = user.preference?.topics || ["ai", "systems", "typescript"];
  const rankedCohortStories = await rankAndSelectStories(allStories, 5, {
    preferredTopics,
    whyItMattersCache,
  });

  if (rankedCohortStories.length === 0) return;

  // -------------------------------------------------------------------------
  // Idempotency: one personal digest per user and per day.
  // -------------------------------------------------------------------------
  const existingDigest = await db.query.digests.findFirst({
    where: and(
      eq(schema.digests.userId, user.id),
      gte(schema.digests.digestDate, dayStart),
      lt(schema.digests.digestDate, dayEnd),
    ),
    with: { audioBrief: true },
  });

  let digestId: string;
  let script: string | null = null;
  let durationSec: number | null = null;

  if (existingDigest) {
    digestId = existingDigest.id;
    result.digestsReused++;

    if (!existingDigest.audioBrief) {
      if (synthesesTracker.count >= MAX_AUDIO_SYNTHESES_PER_RUN) {
        logger.warn(
          { userId: user.id, limit: MAX_AUDIO_SYNTHESES_PER_RUN },
          "MAX_AUDIO_SYNTHESES_PER_RUN reached; skipping incomplete audio brief generation",
        );
        return;
      }
      synthesesTracker.count++;
      const generated = await generateDailyAudioScript(rankedCohortStories, targetDate);
      script = generated.script;
      durationSec = generated.durationSec;
    }
  } else {
    digestId = crypto.randomUUID();
  }

  const route = resolveDeliveryRoute({
    preferredChannel: user.preferredDeliveryChannel,
    channelEnabled: user.preference?.channelEnabled !== false,
    hasTelegramChatId: Boolean(user.telegramChatId),
    hasEmail: Boolean(user.email),
  });

  if (!existingDigest) {
    if (synthesesTracker.count >= MAX_AUDIO_SYNTHESES_PER_RUN) {
      logger.warn(
        { userId: user.id, limit: MAX_AUDIO_SYNTHESES_PER_RUN },
        "MAX_AUDIO_SYNTHESES_PER_RUN reached; skipping new digest audio generation",
      );
      result.deliveriesSkipped++;
      return;
    }
    synthesesTracker.count++;
    // -------------------------------------------------------------------------
    // The fallible generation happens before the database writes.
    // -------------------------------------------------------------------------
    const generated = await generateDailyAudioScript(rankedCohortStories, targetDate);
    script = generated.script;
    durationSec = generated.durationSec;

    const cohortKey = preferredTopics.slice().sort().join(",");

    // -------------------------------------------------------------------------
    // One transaction for the digest, its items and the audio brief.
    // -------------------------------------------------------------------------
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(schema.digests)
        .values({
          id: digestId,
          userId: user.id,
          digestType: "daily_audio",
          status: "generated",
          title: `Daily Audio Briefing — ${targetDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
          digestDate: targetDate,
          generatedAt: new Date(),
          cohortKey,
          isMaster: false,
          degraded: options?.degraded ?? false,
        })
        .onConflictDoNothing()
        .returning({ id: schema.digests.id });

      if (inserted.length === 0) {
        result.digestsReused++;
        return;
      }

      await tx.insert(schema.digestItems).values(
        rankedCohortStories.map((item) => {
          const topSig = item.story.signals[0];
          return {
            id: crypto.randomUUID(),
            digestId,
            storyId: item.story.id,
            title: item.story.canonicalTitle,
            url: topSig?.url || "https://firstcup.tech",
            source: item.story.dominantSource,
            summary: topSig?.summary || "Curated briefing signal.",
            whyItMatters: item.whyItMatters,
            rankScore: item.rankScore,
            position: item.position,
            topics: item.story.topics,
            publishedAt: topSig?.publishedAt || targetDate,
          };
        }),
      );

      await tx.insert(schema.audioBriefs).values({
        id: crypto.randomUUID(),
        digestId,
        // The brief becomes "ready" when the audio job stored the audio.
        status: "pending",
        script,
        audioUrl: null,
        durationSec,
        provider: "elevenlabs",
        deliveryChannel: route?.channel ?? null,
        deliveryStatus: "pending",
      });
    });

    result.digestsCreated++;
  } else if (script !== null && durationSec !== null) {
    await db.insert(schema.audioBriefs).values({
      id: crypto.randomUUID(),
      digestId,
      status: "pending",
      script,
      audioUrl: null,
      durationSec,
      provider: "elevenlabs",
      deliveryChannel: route?.channel ?? null,
      deliveryStatus: "pending",
    });
  }

  // -------------------------------------------------------------------------
  // Delivery chain: the audio job carries the user id, the delivery job is
  // enqueued for the channel the user actually uses.
  // -------------------------------------------------------------------------
  const audioEnabled = user.preference?.audioEnabled !== false;

  if (audioEnabled) {
    if (await enqueueAudioJob({ digestId, userId: user.id })) {
      result.audioJobsEnqueued++;
    }
  } else {
    logger.info({ userId: user.id, digestId }, "Audio disabled for user — skipping audio job");
  }

  if (!route) {
    result.deliveriesSkipped++;
    logger.warn(
      { userId: user.id, digestId },
      "No delivery channel could be resolved for this user — nothing enqueued",
    );
    return;
  }

  if (await enqueueDeliveryJob({ digestId, userId: user.id, channel: route.channel })) {
    result.deliveryJobsEnqueued++;
  }

  logger.info(
    {
      userId: user.id,
      digestId,
      channel: route.channel,
      reason: route.reason,
      reused: Boolean(existingDigest),
    },
    "Personal digest handed over to the delivery chain",
  );
}
