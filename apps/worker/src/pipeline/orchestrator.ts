import { db, recordAuditLog, schema } from "@repo/db";
import {
  clusterAndPersistStories,
  generateAndPersistBlogPost,
  generateDailyAudioScript,
  ingestFromSources,
  normalizeSignals,
  type PipelineOptions,
  type PipelineReport,
  rankAndSelectStories,
} from "@repo/pipeline";
import {
  enqueueAudioJob,
  enqueueDeliveryJob,
  mapWithConcurrency,
  resolveDeliveryChannels,
} from "@repo/pipeline/stages";
import { hasProEntitlement } from "@repo/shared-types/entitlements";
import { and, eq, gte, lt } from "drizzle-orm";
import { synthesizeAudioWithFailover } from "../audio/synthesizer";
import { deliverDigestToNewsletterSubscriber, deliverDigestToUser } from "../delivery/dispatch";
import { workerLogger } from "../lib/logger";

const DIRECT_DELIVERY_CONCURRENCY = 5;

/** Digests are unique per day for the global master edition. */
function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

async function findMasterDigestForDay(dayStart: Date, dayEnd: Date) {
  return db.query.digests.findFirst({
    where: and(
      eq(schema.digests.isMaster, true),
      gte(schema.digests.digestDate, dayStart),
      lt(schema.digests.digestDate, dayEnd),
    ),
    with: { items: true, audioBrief: true },
  });
}

export async function runAutonomousPipeline(options?: PipelineOptions): Promise<PipelineReport> {
  const startedAt = Date.now();
  const errors: string[] = [];
  const now = options?.targetDate || new Date();
  const mode = options?.mode ?? "queue";

  workerLogger.info(
    { trigger: options?.triggerSource || "manual", mode, now: now.toISOString() },
    "🚀 Commencing Global Daily Intelligence Pipeline...",
  );

  const dayStart = startOfUtcDay(now);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

  let existingMasterDigest = await findMasterDigestForDay(dayStart, dayEnd);

  const existingBlogPost = existingMasterDigest
    ? await db.query.blogPosts.findFirst({
        where: and(
          gte(schema.blogPosts.digestDate, dayStart),
          lt(schema.blogPosts.digestDate, dayEnd),
        ),
        columns: { slug: true },
      })
    : undefined;

  let masterDigestId = existingMasterDigest?.id ?? crypto.randomUUID();
  let digestItemsCreated = existingMasterDigest?.items.length ?? 0;
  let masterAudioScript = existingMasterDigest?.audioBrief?.script ?? "";
  let blogPostSlug = existingBlogPost?.slug;
  let itemsIngested = 0;
  let clustersFormed = 0;
  let degraded = Boolean(existingMasterDigest?.degraded);
  let masterStories: Awaited<ReturnType<typeof rankAndSelectStories>> = [];

  if (existingMasterDigest && existingBlogPost) {
    workerLogger.info(
      { masterDigestId, blogPostSlug, digestDate: dayStart.toISOString() },
      "Master digest and blog post already exist for this UTC day — skipping crawl/clustering/LLM stages",
    );
  } else {
    // -------------------------------------------------------------------------
    // Tier 1: Multi-Source Crawling & Signal Ingestion
    // -------------------------------------------------------------------------
    const ingestion = await ingestFromSources();
    const rawSignals = ingestion.signals;
    itemsIngested = rawSignals.length;
    degraded = ingestion.sourceResults.some((result) => result.degraded);

    workerLogger.info({ count: rawSignals.length, degraded }, "Tier 1 complete: signals ingested.");

    if (rawSignals.length === 0) {
      errors.push("No signals ingested from any source adapter.");
      return {
        success: false,
        itemsIngested: 0,
        clustersFormed: 0,
        storiesPersisted: 0,
        digestItemsCreated: 0,
        cohortsProcessed: 0,
        audioJobsEnqueued: 0,
        deliveryJobsEnqueued: 0,
        degraded,
        errors,
        durationMs: Date.now() - startedAt,
      };
    }

    // -------------------------------------------------------------------------
    // Tier 2: Normalization (0 LLM calls) & Vector Clustering
    // -------------------------------------------------------------------------
    const normalizedSignals = await normalizeSignals(rawSignals, now);
    workerLogger.info({ count: normalizedSignals.length }, "Signals normalized and scored.");

    const clusteredStories = await clusterAndPersistStories(normalizedSignals);
    clustersFormed = clusteredStories.length;
    workerLogger.info(
      { clustersCount: clusteredStories.length },
      "Tier 2 complete: clustered into canonical stories.",
    );

    if (clusteredStories.length === 0) {
      errors.push("Failed to form any story clusters from normalized signals.");
      return {
        success: false,
        itemsIngested: rawSignals.length,
        clustersFormed: 0,
        storiesPersisted: 0,
        digestItemsCreated: 0,
        cohortsProcessed: 0,
        audioJobsEnqueued: 0,
        deliveryJobsEnqueued: 0,
        degraded,
        errors,
        durationMs: Date.now() - startedAt,
      };
    }

    // -------------------------------------------------------------------------
    // Tier 3: 2-Stage Editorial Selection, Script & Master Digest Persistence
    // -------------------------------------------------------------------------
    const masterLimit = options?.limit || 6;
    const whyItMattersCache = new Map<string, string>();
    masterStories = await rankAndSelectStories(clusteredStories, masterLimit, {
      whyItMattersCache,
    });
    const formattedDateStr = now.toLocaleDateString("en-US", { month: "short", day: "numeric" });

    // Re-check idempotency after Tier 1-3 in case a concurrent run finished first.
    existingMasterDigest = await findMasterDigestForDay(dayStart, dayEnd);

    masterDigestId = existingMasterDigest?.id ?? crypto.randomUUID();
    digestItemsCreated = existingMasterDigest?.items.length ?? 0;
    masterAudioScript = existingMasterDigest?.audioBrief?.script ?? "";
    let masterDigestAlreadyExisted = Boolean(existingMasterDigest);

    if (!existingMasterDigest) {
      const generatedScript = await generateDailyAudioScript(masterStories, now);
      masterAudioScript = generatedScript.script;

      await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(schema.digests)
          .values({
            id: masterDigestId,
            userId: null,
            digestType: "daily_audio",
            status: "generated",
            title: `Daily Tech Briefing — ${formattedDateStr}`,
            digestDate: now,
            generatedAt: new Date(),
            isMaster: true,
            degraded,
          })
          .onConflictDoNothing()
          .returning({ id: schema.digests.id });

        if (inserted.length === 0) {
          masterDigestAlreadyExisted = true;
          return;
        }

        if (masterStories.length > 0) {
          await tx.insert(schema.digestItems).values(
            masterStories.map((item) => {
              const topSig = item.story.signals[0];
              return {
                id: crypto.randomUUID(),
                digestId: masterDigestId,
                storyId: item.story.id,
                title: item.story.canonicalTitle,
                url: topSig?.url || "https://firstcup.tech",
                source: item.story.dominantSource,
                summary: topSig?.summary || "Curated technology briefing.",
                whyItMatters: item.whyItMatters,
                rankScore: item.rankScore,
                position: item.position,
                topics: item.story.topics,
                publishedAt: topSig?.publishedAt || now,
              };
            }),
          );
          digestItemsCreated = masterStories.length;
        }

        await tx.insert(schema.audioBriefs).values({
          id: crypto.randomUUID(),
          digestId: masterDigestId,
          status: "pending",
          script: generatedScript.script,
          audioUrl: null,
          durationSec: generatedScript.durationSec,
          provider: "deepgram",
          deliveryChannel: null,
          deliveryStatus: "pending",
        });
      });

      if (masterDigestAlreadyExisted) {
        workerLogger.info(
          { masterDigestId, digestDate: dayStart.toISOString() },
          "Master digest for this date already exists — skipping insert",
        );
      }
    } else {
      workerLogger.info(
        { masterDigestId, digestDate: dayStart.toISOString() },
        "Master digest for this date already exists — reusing it",
      );
    }
  }

  // -------------------------------------------------------------------------
  // Tier 3b: Audio Synthesis (1 shared MP3 per day) & Daily Blog Post
  // -------------------------------------------------------------------------
  let audioJobsEnqueued = 0;
  let audioDegraded = degraded;

  const existingReady = existingMasterDigest?.audioBrief?.status === "ready";

  if (mode === "direct") {
    if (!existingReady && masterAudioScript.trim().length > 0) {
      try {
        await synthesizeAudioWithFailover(masterAudioScript, masterDigestId);
        audioJobsEnqueued = 1;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        audioDegraded = true;
        await db
          .update(schema.audioBriefs)
          .set({ status: "failed", errorMessage: message, updatedAt: new Date() })
          .where(eq(schema.audioBriefs.digestId, masterDigestId));
        await db
          .update(schema.digests)
          .set({ degraded: true, updatedAt: new Date() })
          .where(eq(schema.digests.id, masterDigestId));
        workerLogger.error(
          { masterDigestId, err: message },
          "Audio synthesis failed in direct mode — proceeding with text delivery",
        );
      }
    }
  } else if (!existingReady && (await enqueueAudioJob({ digestId: masterDigestId }))) {
    audioJobsEnqueued += 1;
  }

  if (!blogPostSlug) {
    try {
      blogPostSlug = await generateAndPersistBlogPost(masterStories, now);
    } catch (err: unknown) {
      const msg = `Blog generation error: ${err instanceof Error ? err.message : String(err)}`;
      workerLogger.error(msg);
      errors.push(msg);
    }
  }

  // -------------------------------------------------------------------------
  // Tier 4: Subscriber Delivery Fan-Out (Single Global Edition)
  // -------------------------------------------------------------------------
  let cohortsProcessed = 0;
  let deliveryJobsEnqueued = 0;

  try {
    const allUsers = await db.query.users.findMany({
      where: eq(schema.users.banned, false),
      with: { preference: true },
    });

    const eligibleUsers = allUsers.filter((u) => hasProEntitlement(u));
    const targeted: Array<{ userId: string; channel: "telegram" | "email" }> = [];
    const emailedAddresses = new Set<string>();

    for (const user of eligibleUsers) {
      const routes = resolveDeliveryChannels({
        telegramEnabled: user.preference?.channelEnabled !== false,
        emailDigestEnabled: user.preference?.emailDigest === true,
        hasTelegramChatId: Boolean(user.telegramChatId),
        hasEmail: Boolean(user.email),
      });
      for (const route of routes) {
        targeted.push({ userId: user.id, channel: route.channel });
        if (route.channel === "email" && user.email) {
          emailedAddresses.add(user.email.trim().toLowerCase());
        }
      }
    }

    const activeSubscribers = await db.query.newsletterSubscribers.findMany({
      where: eq(schema.newsletterSubscribers.status, "active"),
      columns: { id: true, email: true },
    });

    const targetedSubscribers = activeSubscribers.filter(
      (sub) => !emailedAddresses.has(sub.email.trim().toLowerCase()),
    );

    cohortsProcessed = eligibleUsers.length + targetedSubscribers.length;

    if (mode === "direct") {
      await mapWithConcurrency(targeted, DIRECT_DELIVERY_CONCURRENCY, async (target) => {
        try {
          const outcome = await deliverDigestToUser({
            digestId: masterDigestId,
            userId: target.userId,
            channel: target.channel,
            isFinalAttempt: true,
            skipAudioWait: true,
          });
          if (outcome.delivered) {
            deliveryJobsEnqueued += 1;
          }
        } catch (err: unknown) {
          const msg = `delivery ${target.userId} (${target.channel}): ${
            err instanceof Error ? err.message : String(err)
          }`;
          errors.push(msg);
          workerLogger.error(
            { userId: target.userId, err: msg },
            "Direct subscriber delivery failed",
          );
        }
      });

      await mapWithConcurrency(targetedSubscribers, DIRECT_DELIVERY_CONCURRENCY, async (sub) => {
        try {
          const outcome = await deliverDigestToNewsletterSubscriber({
            digestId: masterDigestId,
            subscriberId: sub.id,
          });
          if (outcome.delivered) {
            deliveryJobsEnqueued += 1;
          }
        } catch (err: unknown) {
          const msg = `newsletter delivery ${sub.email}: ${
            err instanceof Error ? err.message : String(err)
          }`;
          errors.push(msg);
          workerLogger.error(
            { subscriberId: sub.id, email: sub.email, err: msg },
            "Direct newsletter delivery failed",
          );
        }
      });
    } else {
      for (const target of targeted) {
        if (
          await enqueueDeliveryJob({
            digestId: masterDigestId,
            userId: target.userId,
            channel: target.channel,
          })
        ) {
          deliveryJobsEnqueued += 1;
        }
      }
    }

    workerLogger.info(
      {
        mode,
        eligibleUsers: eligibleUsers.length,
        targetedUserDeliveries: targeted.length,
        targetedNewsletterDeliveries: targetedSubscribers.length,
        deliveryJobsEnqueued,
      },
      "Tier 4 complete: global daily edition dispatched to subscribers.",
    );
  } catch (err: unknown) {
    const msg = `Subscriber delivery fan-out error: ${err instanceof Error ? err.message : String(err)}`;
    workerLogger.error(msg);
    errors.push(msg);
  }

  const durationMs = Date.now() - startedAt;
  const success = errors.length === 0;

  await recordAuditLog({
    actorRole: options?.triggerSource || "manual",
    category: "pipeline",
    action: success ? "pipeline.completed" : "pipeline.failed",
    targetType: "digest",
    targetId: masterDigestId,
    summary: success
      ? `Pipeline run (${options?.triggerSource || "manual"}, ${mode}) completed — ${deliveryJobsEnqueued} delivery(ies) sent`
      : `Pipeline run (${options?.triggerSource || "manual"}, ${mode}) completed with ${errors.length} error(s)`,
    metadata: {
      triggerSource: options?.triggerSource || "manual",
      mode,
      blogPostSlug,
      itemsIngested,
      clustersFormed,
      audioJobsEnqueued,
      deliveryJobsEnqueued,
      degraded: audioDegraded,
      errors,
      durationMs,
    },
  });

  workerLogger.info(
    {
      masterDigestId,
      blogPostSlug,
      itemsIngested,
      clusters: clustersFormed,
      subscribersEligible: cohortsProcessed,
      audioJobsEnqueued,
      deliveryJobsEnqueued,
      degraded: audioDegraded,
      success,
      errors,
      durationMs,
    },
    success
      ? "🎉 Global Daily Intelligence Pipeline completed successfully!"
      : "⚠️ Global Daily Intelligence Pipeline completed WITH ERRORS",
  );

  return {
    success,
    masterDigestId,
    blogPostSlug,
    itemsIngested,
    clustersFormed,
    storiesPersisted: clustersFormed,
    digestItemsCreated,
    cohortsProcessed,
    audioJobsEnqueued,
    deliveryJobsEnqueued,
    degraded: audioDegraded,
    errors,
    durationMs,
  };
}
