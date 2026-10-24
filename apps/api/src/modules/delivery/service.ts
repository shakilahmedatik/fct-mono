import { db, schema } from "@repo/db";
import { eq } from "drizzle-orm";
import { type IdempotencyStore, runIdempotently } from "../../lib/idempotency";
import { redis } from "../../lib/redis";
import { verifyTelegramLinkToken } from "../../lib/telegram";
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
};

export function createDeliveryService(deps: DeliveryDependencies) {
  const { store, linkChat } = deps;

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
        const verification = verifyTelegramLinkToken(token);
        if (!verification.valid || !verification.userId) {
          logger.warn(
            { reason: verification.reason },
            "Rejected Telegram /start with an invalid link token",
          );
          return;
        }

        await linkChat(verification.userId, chatId, username);
        logger.info({ userId: verification.userId }, "Linked Telegram chat to user");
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
    await db
      .update(schema.users)
      .set({
        telegramChatId: chatId,
        telegramUsername: username,
        updatedAt: new Date(),
      })
      .where(eq(schema.users.id, userId));
  },
});
