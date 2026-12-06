import { zValidator } from "@hono/zod-validator";
import { db, recordAuditLog, schema } from "@repo/db";
import {
  getAIProviderStatuses,
  getAISettings,
  getAudioProviderStatuses,
  getAudioSettings,
} from "@repo/pipeline";
import { ROLES, type Role } from "@repo/shared-types/permissions";
import { and, count, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { isDirectQueueMode } from "../../lib/queue-client";
import { redis } from "../../lib/redis";
import { authGuard } from "../../middleware/auth-guard";
import { logger } from "../../middleware/logger";
import { requireBackOffice, requirePermission } from "../../middleware/role-guard";
import type { AppBindings } from "../../types";

const banUserSchema = z.object({
  banned: z.boolean(),
  banReason: z.string().max(500).optional(),
  // A ban may be permanent (no expiry) or temporary. The expiry has to be
  // writable, otherwise `ban_expires` is dead data and a temporary ban can
  // never be lifted.
  banExpires: z
    .union([z.iso.datetime({ offset: true }), z.iso.datetime(), z.literal(null)])
    .optional()
    .nullable(),
});

const setUserRoleSchema = z.object({
  role: z.enum(ROLES as [Role, ...Role[]]),
});

const adminUserQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  q: z.string().trim().min(1).max(200).optional(),
  role: z.enum(ROLES as [Role, ...Role[]]).optional(),
  banned: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

const adminDigestQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

const adminContactsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  q: z.string().trim().min(1).max(200).optional(),
});

const adminSubscribersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  q: z.string().trim().min(1).max(200).optional(),
  status: z.enum(["active", "unsubscribed"]).optional(),
});

const adminDeliveriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  channel: z.enum(["telegram", "email"]).optional(),
  status: z.enum(["sent", "failed", "skipped"]).optional(),
  digestId: z.string().trim().min(1).max(200).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const adminAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  category: z.enum(["admin", "user", "pipeline", "delivery", "newsletter"]).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

export const adminRouter = new Hono<AppBindings>()
  .use("*", authGuard)
  // Any back-office role may enter; each route then demands its own permission
  // from the shared access-control matrix.
  .use("*", requireBackOffice)
  .get("/stats", requirePermission({ dashboard: ["read"] }), async (c) => {
    const [userCount] = await db.select({ value: count() }).from(schema.users);
    const [digestCount] = await db.select({ value: count() }).from(schema.digests);
    const [subscriberCount] = await db
      .select({ value: count() })
      .from(schema.newsletterSubscribers);
    const [feedbackCount] = await db.select({ value: count() }).from(schema.feedback);

    return c.json({
      stats: {
        totalUsers: userCount?.value ?? 0,
        totalDigests: digestCount?.value ?? 0,
        totalSubscribers: subscriberCount?.value ?? 0,
        totalFeedback: feedbackCount?.value ?? 0,
      },
    });
  })
  .get("/users", requirePermission({ user: ["list"] }), async (c) => {
    // Paginated and filterable. The previous version hard-limited to 50 rows
    // with no way to page, so operators could not see accounts beyond the
    // first page — including banned ones.
    const query = adminUserQuerySchema.safeParse({
      limit: c.req.query("limit") ?? 50,
      offset: c.req.query("offset") ?? 0,
      q: c.req.query("q") ?? undefined,
      role: c.req.query("role") ?? undefined,
      banned: c.req.query("banned") ?? undefined,
    });

    if (!query.success) {
      return c.json({ error: "Invalid query parameters" }, 400);
    }

    const { limit, offset, q, role, banned } = query.data;

    const conditions = [];
    if (role) conditions.push(eq(schema.users.role, role));
    if (banned !== undefined) conditions.push(eq(schema.users.banned, banned));
    if (q) {
      conditions.push(
        or(
          ilike(schema.users.name, `%${q}%`),
          ilike(schema.users.email, `%${q}%`),
          ilike(schema.users.telegramUsername, `%${q}%`),
        ) as SQL,
      );
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [users, total] = await Promise.all([
      db.query.users.findMany({
        where,
        orderBy: [desc(schema.users.createdAt)],
        limit,
        offset,
        columns: {
          id: true,
          name: true,
          email: true,
          role: true,
          plan: true,
          banned: true,
          banReason: true,
          telegramChatId: true,
          telegramUsername: true,
          preferredDeliveryChannel: true,
          createdAt: true,
        },
        with: {
          preference: {
            columns: {
              channelEnabled: true,
              emailDigest: true,
            },
          },
        },
      }),
      db.select({ value: count() }).from(schema.users).where(where),
    ]);

    return c.json({ users, total: total[0]?.value ?? 0, limit, offset });
  })
  .post(
    "/users/:id/ban",
    requirePermission({ user: ["ban"] }),
    zValidator("json", banUserSchema),
    async (c) => {
      const id = c.req.param("id");
      const { banned, banReason, banExpires } = c.req.valid("json");

      // An unban always clears the expiry, and a ban with an expiry in the past
      // is meaningless — the guard treats it as not banned anyway.
      const expiry = banned && banExpires ? new Date(banExpires) : null;

      const [updated] = await db
        .update(schema.users)
        .set({
          banned: Boolean(banned),
          banReason: banReason || null,
          banExpires: expiry,
          updatedAt: new Date(),
        })
        .where(eq(schema.users.id, id))
        .returning();

      if (!updated) {
        return c.json({ error: "User not found" }, 404);
      }

      // A ban only takes effect if the user's existing sessions are revoked —
      // otherwise the banned account keeps working with the cookie it already
      // holds.
      if (updated.banned) {
        try {
          await db.delete(schema.sessions).where(eq(schema.sessions.userId, id));
        } catch (error) {
          logger.error(
            { err: error instanceof Error ? error.message : String(error), userId: id },
            "Failed to revoke sessions for banned user",
          );
        }
      }

      const actor = c.get("user");
      await recordAuditLog({
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        category: "admin",
        action: updated.banned ? "admin.user_banned" : "admin.user_unbanned",
        targetType: "user",
        targetId: updated.id,
        summary: updated.banned
          ? `Suspended user ${updated.email}${banReason ? ` (${banReason})` : ""}`
          : `Restored access for user ${updated.email}`,
        metadata: { banReason: banReason ?? null },
      });

      return c.json({ user: updated });
    },
  )
  .post(
    "/users/:id/role",
    requirePermission({ user: ["set-role"] }),
    zValidator("json", setUserRoleSchema),
    async (c) => {
      const id = c.req.param("id");
      const actor = c.get("user");
      const { role } = c.req.valid("json");

      if (actor.id === id && role !== "admin") {
        return c.json({ error: "Cannot demote your own admin account" }, 400);
      }

      const [existing] = await db
        .select({ id: schema.users.id, role: schema.users.role })
        .from(schema.users)
        .where(eq(schema.users.id, id))
        .limit(1);

      if (!existing) {
        return c.json({ error: "User not found" }, 404);
      }

      const [updated] = await db
        .update(schema.users)
        .set({
          role,
          updatedAt: new Date(),
        })
        .where(eq(schema.users.id, id))
        .returning();

      // Revoke existing sessions whenever a user's role changes so privileges
      // take effect immediately and a demoted account cannot keep acting with
      // an already-issued session cookie.
      if (existing.role !== role) {
        try {
          await db.delete(schema.sessions).where(eq(schema.sessions.userId, id));
        } catch (error) {
          logger.error(
            { err: error instanceof Error ? error.message : String(error), userId: id },
            "Failed to revoke sessions after role change",
          );
        }

        await recordAuditLog({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          category: "admin",
          action: "admin.user_role_updated",
          targetType: "user",
          targetId: updated.id,
          summary: `Changed role for ${updated.email} from ${existing.role} to ${role}`,
          metadata: { previousRole: existing.role, newRole: role },
        });
      }

      return c.json({ user: updated });
    },
  )
  .get("/digests", requirePermission({ digest: ["read"] }), async (c) => {
    const query = adminDigestQuerySchema.safeParse({
      limit: c.req.query("limit") ?? 50,
      offset: c.req.query("offset") ?? 0,
    });

    if (!query.success) {
      return c.json({ error: "Invalid query parameters" }, 400);
    }

    const { limit, offset } = query.data;

    const [digests, total] = await Promise.all([
      db.query.digests.findMany({
        orderBy: [desc(schema.digests.digestDate)],
        limit,
        offset,
        with: {
          user: {
            columns: {
              name: true,
              email: true,
            },
          },
          audioBrief: true,
        },
      }),
      db.select({ value: count() }).from(schema.digests),
    ]);

    const digestIds = digests.map((d) => d.id);
    const attemptRows =
      digestIds.length > 0
        ? await db
            .select({
              digestId: schema.deliveryAttempts.digestId,
              channel: schema.deliveryAttempts.channel,
              status: schema.deliveryAttempts.status,
            })
            .from(schema.deliveryAttempts)
            .where(inArray(schema.deliveryAttempts.digestId, digestIds))
        : [];

    const summaryByDigest = new Map<
      string,
      {
        channels: Map<string, { channel: string; sent: number; failed: number; skipped: number }>;
        totalSent: number;
        totalFailed: number;
        totalSkipped: number;
      }
    >();

    for (const row of attemptRows) {
      let digestAgg = summaryByDigest.get(row.digestId);
      if (!digestAgg) {
        digestAgg = { channels: new Map(), totalSent: 0, totalFailed: 0, totalSkipped: 0 };
        summaryByDigest.set(row.digestId, digestAgg);
      }
      let channelAgg = digestAgg.channels.get(row.channel);
      if (!channelAgg) {
        channelAgg = { channel: row.channel, sent: 0, failed: 0, skipped: 0 };
        digestAgg.channels.set(row.channel, channelAgg);
      }
      if (row.status === "sent") {
        channelAgg.sent += 1;
        digestAgg.totalSent += 1;
      } else if (row.status === "failed") {
        channelAgg.failed += 1;
        digestAgg.totalFailed += 1;
      } else if (row.status === "skipped") {
        channelAgg.skipped += 1;
        digestAgg.totalSkipped += 1;
      }
    }

    const enrichedDigests = digests.map((d) => {
      const agg = summaryByDigest.get(d.id);
      return {
        ...d,
        deliverySummary: agg
          ? {
              channels: Array.from(agg.channels.values()).sort((a, b) =>
                a.channel.localeCompare(b.channel),
              ),
              totalSent: agg.totalSent,
              totalFailed: agg.totalFailed,
              totalSkipped: agg.totalSkipped,
            }
          : {
              channels: [],
              totalSent: 0,
              totalFailed: 0,
              totalSkipped: 0,
            },
      };
    });

    return c.json({ digests: enrichedDigests, total: total[0]?.value ?? 0, limit, offset });
  })
  .get("/contacts", requirePermission({ dashboard: ["read"] }), async (c) => {
    const query = adminContactsQuerySchema.safeParse({
      limit: c.req.query("limit") ?? 50,
      offset: c.req.query("offset") ?? 0,
      q: c.req.query("q") ?? undefined,
    });

    if (!query.success) {
      return c.json({ error: "Invalid query parameters" }, 400);
    }

    const { limit, offset, q } = query.data;
    const where = q
      ? or(
          ilike(schema.contactMessages.name, `%${q}%`),
          ilike(schema.contactMessages.email, `%${q}%`),
          ilike(schema.contactMessages.subject, `%${q}%`),
          ilike(schema.contactMessages.message, `%${q}%`),
        )
      : undefined;

    const [contacts, total] = await Promise.all([
      db.query.contactMessages.findMany({
        where,
        orderBy: [desc(schema.contactMessages.createdAt)],
        limit,
        offset,
      }),
      db.select({ value: count() }).from(schema.contactMessages).where(where),
    ]);

    return c.json({ contacts, total: total[0]?.value ?? 0, limit, offset });
  })
  .delete("/contacts/:id", requirePermission({ user: ["ban"] }), async (c) => {
    const id = c.req.param("id");
    const [deleted] = await db
      .delete(schema.contactMessages)
      .where(eq(schema.contactMessages.id, id))
      .returning({ id: schema.contactMessages.id, email: schema.contactMessages.email });

    if (!deleted) {
      return c.json({ error: "Contact message not found" }, 404);
    }

    const actor = c.get("user");
    await recordAuditLog({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      category: "admin",
      action: "admin.contact_deleted",
      targetType: "contact",
      targetId: deleted.id,
      summary: `Deleted contact inquiry from ${deleted.email}`,
    });

    return c.json({ deleted: true, id: deleted.id });
  })
  .get("/subscribers", requirePermission({ dashboard: ["read"] }), async (c) => {
    const query = adminSubscribersQuerySchema.safeParse({
      limit: c.req.query("limit") ?? 50,
      offset: c.req.query("offset") ?? 0,
      q: c.req.query("q") ?? undefined,
      status: c.req.query("status") ?? undefined,
    });

    if (!query.success) {
      return c.json({ error: "Invalid query parameters" }, 400);
    }

    const { limit, offset, q, status } = query.data;
    const conditions: SQL[] = [];
    if (status) conditions.push(eq(schema.newsletterSubscribers.status, status));
    if (q) conditions.push(ilike(schema.newsletterSubscribers.email, `%${q}%`));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [subscribers, total] = await Promise.all([
      db.query.newsletterSubscribers.findMany({
        where,
        orderBy: [desc(schema.newsletterSubscribers.subscribedAt)],
        limit,
        offset,
        columns: {
          id: true,
          email: true,
          status: true,
          subscribedAt: true,
          lastEmailedAt: true,
        },
      }),
      db.select({ value: count() }).from(schema.newsletterSubscribers).where(where),
    ]);

    return c.json({ subscribers, total: total[0]?.value ?? 0, limit, offset });
  })
  .get("/deliveries", requirePermission({ digest: ["read"] }), async (c) => {
    const query = adminDeliveriesQuerySchema.safeParse({
      limit: c.req.query("limit") ?? 50,
      offset: c.req.query("offset") ?? 0,
      channel: c.req.query("channel") ?? undefined,
      status: c.req.query("status") ?? undefined,
      digestId: c.req.query("digestId") ?? undefined,
      q: c.req.query("q") ?? undefined,
    });

    if (!query.success) {
      return c.json({ error: "Invalid query parameters" }, 400);
    }

    const { limit, offset, channel, status, digestId, q } = query.data;
    const conditions: SQL[] = [];
    if (channel) conditions.push(eq(schema.deliveryAttempts.channel, channel));
    if (status) conditions.push(eq(schema.deliveryAttempts.status, status));
    if (digestId) conditions.push(eq(schema.deliveryAttempts.digestId, digestId));

    if (q) {
      const [matchingUsers, matchingDigests] = await Promise.all([
        db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(
            or(
              ilike(schema.users.name, `%${q}%`),
              ilike(schema.users.email, `%${q}%`),
              ilike(schema.users.telegramUsername, `%${q}%`),
              ilike(schema.users.telegramChatId, `%${q}%`),
            ),
          )
          .limit(200),
        db
          .select({ id: schema.digests.id })
          .from(schema.digests)
          .where(ilike(schema.digests.title, `%${q}%`))
          .limit(100),
      ]);

      const searchClauses: SQL[] = [
        ilike(schema.deliveryAttempts.recipientEmail, `%${q}%`),
        ilike(schema.deliveryAttempts.messageId, `%${q}%`),
        ilike(schema.deliveryAttempts.errorMessage, `%${q}%`),
      ];
      if (matchingUsers.length > 0) {
        searchClauses.push(
          inArray(
            schema.deliveryAttempts.userId,
            matchingUsers.map((u) => u.id),
          ),
        );
      }
      if (matchingDigests.length > 0) {
        searchClauses.push(
          inArray(
            schema.deliveryAttempts.digestId,
            matchingDigests.map((d) => d.id),
          ),
        );
      }
      conditions.push(or(...searchClauses) as SQL);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [attempts, total] = await Promise.all([
      db.query.deliveryAttempts.findMany({
        where,
        orderBy: [desc(schema.deliveryAttempts.createdAt)],
        limit,
        offset,
        with: {
          digest: {
            columns: {
              id: true,
              title: true,
              digestDate: true,
            },
          },
          user: {
            columns: {
              id: true,
              name: true,
              email: true,
              telegramUsername: true,
              telegramChatId: true,
            },
          },
          subscriber: {
            columns: {
              id: true,
              email: true,
              status: true,
            },
          },
        },
      }),
      db.select({ value: count() }).from(schema.deliveryAttempts).where(where),
    ]);

    const deliveries = attempts.map((attempt) => {
      const recipientType = attempt.subscriberId ? "subscriber" : "user";
      const recipientEmail =
        attempt.recipientEmail ?? attempt.user?.email ?? attempt.subscriber?.email ?? null;
      const recipientName =
        attempt.user?.name ?? (attempt.subscriber ? "Newsletter Subscriber" : "—");
      const recipientTarget =
        attempt.channel === "telegram"
          ? attempt.user?.telegramUsername
            ? `@${attempt.user.telegramUsername}`
            : attempt.user?.telegramChatId || "Telegram"
          : recipientEmail || "—";

      return {
        id: attempt.id,
        digestId: attempt.digestId,
        digestTitle: attempt.digest?.title ?? "Daily Briefing",
        digestDate: attempt.digest?.digestDate ?? attempt.createdAt,
        recipientType,
        recipientName,
        recipientEmail,
        recipientTarget,
        telegramUsername: attempt.user?.telegramUsername ?? null,
        telegramChatId: attempt.user?.telegramChatId ?? null,
        channel: attempt.channel,
        status: attempt.status,
        messageId: attempt.messageId,
        errorMessage: attempt.errorMessage,
        deliveredAt: attempt.deliveredAt,
        createdAt: attempt.createdAt,
      };
    });

    return c.json({ deliveries, total: total[0]?.value ?? 0, limit, offset });
  })
  .get("/audit-logs", requirePermission({ dashboard: ["read"] }), async (c) => {
    const query = adminAuditLogsQuerySchema.safeParse({
      limit: c.req.query("limit") ?? 50,
      offset: c.req.query("offset") ?? 0,
      category: c.req.query("category") ?? undefined,
      q: c.req.query("q") ?? undefined,
    });

    if (!query.success) {
      return c.json({ error: "Invalid query parameters" }, 400);
    }

    const { limit, offset, category, q } = query.data;
    const conditions: SQL[] = [];
    if (category) conditions.push(eq(schema.auditLogs.category, category));
    if (q) {
      conditions.push(
        or(
          ilike(schema.auditLogs.summary, `%${q}%`),
          ilike(schema.auditLogs.action, `%${q}%`),
          ilike(schema.auditLogs.actorEmail, `%${q}%`),
          ilike(schema.auditLogs.targetId, `%${q}%`),
        ) as SQL,
      );
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [logs, total] = await Promise.all([
      db.query.auditLogs.findMany({
        where,
        orderBy: [desc(schema.auditLogs.createdAt)],
        limit,
        offset,
      }),
      db.select({ value: count() }).from(schema.auditLogs).where(where),
    ]);

    return c.json({ logs, total: total[0]?.value ?? 0, limit, offset });
  })
  .get("/infrastructure", requirePermission({ dashboard: ["read"] }), async (c) => {
    const withTimeout = async <T>(op: Promise<T>, fallback: T): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          op,
          new Promise<T>((resolve) => {
            timer = setTimeout(() => resolve(fallback), 2000);
          }),
        ]);
      } catch {
        return fallback;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const queueMode = isDirectQueueMode() ? "direct" : "queue";

    const [postgresOk, redisOk, aiSettings, audioSettings, latestMaster] = await Promise.all([
      withTimeout(
        (async () => {
          await db.$client`SELECT 1`;
          return true;
        })(),
        false,
      ),
      withTimeout(
        (async () => {
          if (redis.status === "wait") {
            await redis.connect();
          }
          if (redis.status !== "ready") return false;
          await redis.ping();
          return true;
        })(),
        false,
      ),
      getAISettings(),
      getAudioSettings(),
      queueMode === "direct"
        ? withTimeout(
            db.query.digests.findFirst({
              where: eq(schema.digests.isMaster, true),
              orderBy: [desc(schema.digests.digestDate)],
              columns: {
                id: true,
                digestDate: true,
                status: true,
              },
              with: {
                audioBrief: {
                  columns: {
                    provider: true,
                    status: true,
                  },
                },
              },
            }),
            null,
          )
        : Promise.resolve(null),
    ]);

    const dbHost = (process.env.DATABASE_URL || "").toLowerCase();
    const isNeon = dbHost.includes("neon.tech");

    const redisUrl = (process.env.REDIS_URL || "").toLowerCase();
    const isUpstash = redisUrl.includes("upstash.io");

    const storageEndpoint = (process.env.STORAGE_ENDPOINT || "").toLowerCase();
    const isR2 = storageEndpoint.includes("r2.cloudflarestorage.com");
    const storageConfigured = Boolean(
      process.env.STORAGE_ENDPOINT &&
        process.env.STORAGE_ACCESS_KEY_ID &&
        process.env.STORAGE_SECRET_ACCESS_KEY,
    );
    const storageBucket = process.env.STORAGE_BUCKET || "first-cup-tech-audio";

    const aiProviders = getAIProviderStatuses(aiSettings);
    const activeAi = aiProviders.find((p) => p.isActive) ?? aiProviders.find((p) => p.isConfigured);
    const audioProviders = getAudioProviderStatuses(audioSettings);
    const activeAudio =
      audioProviders.find((p) => p.isActive) ?? audioProviders.find((p) => p.isConfigured);

    const PIPELINE_FRESHNESS_MS = 30 * 60 * 60 * 1000;
    const isDirectFresh = Boolean(
      latestMaster &&
        Date.now() - new Date(latestMaster.digestDate).getTime() <= PIPELINE_FRESHNESS_MS,
    );
    const directRunDate = latestMaster
      ? new Date(latestMaster.digestDate).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        })
      : null;

    const pipelineNode =
      queueMode === "direct"
        ? {
            id: "pipeline",
            name: "Daily Pipeline (Actions)",
            detail: directRunDate
              ? `Last run: ${directRunDate} · ${activeAi?.activeModel ?? "deepseek-flash"}`
              : "GitHub Actions · Direct runner",
            ok: isDirectFresh,
            statusLabel: !latestMaster ? "No runs yet" : isDirectFresh ? "Active" : "Stale",
          }
        : {
            id: "pipeline",
            name: `${activeAi?.name ?? "DeepSeek"} & ${activeAudio?.name ?? "TTS"}`,
            detail: "BullMQ background workers",
            ok: Boolean(activeAi?.isConfigured && activeAudio?.isConfigured),
            statusLabel: activeAi?.isConfigured ? "Configured" : "Not configured",
          };

    return c.json({
      queueMode,
      services: [
        {
          id: "postgres",
          name: isNeon ? "Neon Postgres" : "PostgreSQL",
          detail: "pgvector · Primary database",
          ok: postgresOk,
          statusLabel: postgresOk ? "Connected" : "Unreachable",
        },
        {
          id: "redis",
          name: isUpstash ? "Upstash Redis" : "Redis",
          detail: queueMode === "direct" ? "Cache & rate limiting" : "Queue broker & cache",
          ok: redisOk,
          statusLabel: redisOk ? "Connected" : "Unreachable",
        },
        {
          id: "storage",
          name: isR2 ? "Cloudflare R2" : "S3 Storage",
          detail: `Bucket: ${storageBucket}`,
          ok: storageConfigured,
          statusLabel: storageConfigured ? "Configured" : "Not configured",
        },
        pipelineNode,
      ],
    });
  });
