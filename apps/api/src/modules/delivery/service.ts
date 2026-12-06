import { db, recordAuditLog, schema } from "@repo/db";
import { eq } from "drizzle-orm";
import { type IdempotencyStore, runIdempotently } from "../../lib/idempotency";
import { redis } from "../../lib/redis";
import { resolveTelegramLinkToken } from "../../lib/telegram";
import { logger } from "../../middleware/logger";

const UPDATE_DEDUPE_TTL_SECONDS = 60 * 60 * 24;

export type TelegramUpdate = {
  update_id?: number;
  message?: {
    chat: { id: number | string };
    text?: string;
    from?: { username?: string };
  };
};

export type HandleResult = {
  ok: boolean;
  duplicate?: boolean;
  linked?: boolean;
  retryable?: boolean;
};

/**
 * Collaborators the service needs.
 *
 * Injected rather than imported directly so the dedupe-marker behaviour can be
 * exercised against fakes. A Bun module mock cannot do this: `app.ts` already
 * imports the real database module, so the mock is registered too late to
 * replace the references captured at load time.
 */
export type DeliveryDependencies = {
  store: IdempotencyStore;
  linkChat(userId: string, chatId: string, username: string | undefined): Promise<void>;
  verifyLinkToken?(token: string): Promise<{ valid: boolean; userId?: string; reason?: string }>;
  sendReply?(chatId: string, text: string): Promise<void>;
};

async function sendTelegramBotReply(chatId: string, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || process.env.NODE_ENV === "test") return;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      logger.warn(
        { status: res.status, errText: errText.slice(0, 200) },
        "Failed to send Telegram webhook confirmation reply",
      );
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "Error sending Telegram webhook confirmation reply",
    );
  }
}

export function createDeliveryService(deps: DeliveryDependencies) {
  const { store, linkChat, sendReply } = deps;
  const verifyLinkToken = deps.verifyLinkToken ?? resolveTelegramLinkToken;

  const applyUpdate = async (update: TelegramUpdate): Promise<void> => {
    const message = update.message;
    if (!message?.text) return;

    const chatId = String(message.chat.id);
    const text = message.text.trim();
    const username = message.from?.username;

    // Handle /start <signed-token>
    if (text.startsWith("/start")) {
      const parts = text.split(/\s+/);
      if (parts.length > 1) {
        const token = parts[1];

        // The token must be a signed, unexpired link token. A bare user id is
        // rejected: accepting one would let anyone rebind another account's
        // Telegram chat and receive that account's digests.
        const verification = await verifyLinkToken(token);
        if (!verification.valid || !verification.userId) {
          logger.warn(
            { reason: verification.reason },
            "Rejected Telegram /start with an invalid link token",
          );
          await sendReply?.(
            chatId,
            "Your Telegram link expired or is invalid. Open https://app.firstcup.tech/preferences and click Connect Telegram Bot to generate a fresh link.",
          );
          return;
        }

        await linkChat(verification.userId, chatId, username);
        logger.info({ userId: verification.userId }, "Linked Telegram chat to user");
        await sendReply?.(
          chatId,
          "Connected to First Cup Tech! Your morning engineering briefings and audio summaries will be delivered here daily at 00:00 UTC (06:00 BST).",
        );
      } else {
        logger.info({ chatId }, "Received Telegram /start without a link token");
        await sendReply?.(
          chatId,
          "Welcome to First Cup Tech! To link your account, sign in at https://app.firstcup.tech/preferences and click Connect Telegram Bot.",
        );
      }
    }
  };

  return {
    async handleTelegramWebhook(update: TelegramUpdate): Promise<HandleResult> {
      // Telegram retries updates, so each update id must be applied once. The
      // claim is two-state and the `done` marker is only written after the
      // user row has actually been updated: claiming up front meant a crash
      // between the claim and the write answered `ok: true` while the chat link
      // was lost for good, and Telegram never retried.
      if (typeof update.update_id !== "number") {
        await applyUpdate(update);
        return { ok: true };
      }

      const outcome = await runIdempotently(
        store,
        `telegram:update:${update.update_id}`,
        { doneTtlSeconds: UPDATE_DEDUPE_TTL_SECONDS },
        () => applyUpdate(update),
        { label: "telegram-update", log: logger },
      );

      if (outcome === "duplicate") {
        return { ok: true, duplicate: true };
      }

      if (outcome === "in-flight") {
        // `ok: false` makes the route answer 503, which is what Telegram needs
        // to redeliver the update.
        return { ok: false, retryable: true };
      }

      return { ok: true };
    },
  };
}

export const deliveryService = createDeliveryService({
  store: redis,
  linkChat: async (userId, chatId, username) => {
    const now = new Date();
    await db
      .update(schema.users)
      .set({
        telegramChatId: chatId,
        telegramUsername: username ?? null,
        updatedAt: now,
      })
      .where(eq(schema.users.id, userId));

    const existingPref = await db.query.userPreferences.findFirst({
      where: eq(schema.userPreferences.userId, userId),
    });

    if (existingPref) {
      await db
        .update(schema.userPreferences)
        .set({ channelEnabled: true, updatedAt: now })
        .where(eq(schema.userPreferences.id, existingPref.id));
    } else {
      await db.insert(schema.userPreferences).values({
        id: crypto.randomUUID(),
        userId,
        topics: ["ai", "systems", "backend", "database"],
        skillLevel: "intermediate",
        timezone: "UTC",
        deliveryHour: 0,
        audioEnabled: true,
        channelEnabled: true,
        deliveryCadence: "daily",
        voicePersona: "alloy",
        playbackSpeed: 1,
        emailDigest: false,
        emailAlerts: false,
      });
    }

    await recordAuditLog({
      actorId: userId,
      actorRole: "user",
      category: "user",
      action: "user.telegram_linked",
      targetType: "user",
      targetId: userId,
      summary: `Telegram bot linked${username ? ` (@${username})` : ""} for chat ${chatId}`,
      metadata: { chatId, username: username ?? null },
    });
  },
  sendReply: sendTelegramBotReply,
});
