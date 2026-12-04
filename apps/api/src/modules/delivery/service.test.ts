import { describe, expect, it } from "bun:test";
import type { IdempotencyStore } from "../../lib/idempotency";
import {
  buildTelegramDeepLink,
  generateTelegramLinkCode,
  isValidTelegramStartPayload,
} from "../../lib/telegram";
import { createDeliveryService } from "./service";

class MemoryStore implements IdempotencyStore {
  private readonly map = new Map<string, string>();

  async set(key: string, value: string, ex: "EX", ttl: string, nx: "NX"): Promise<"OK" | null>;
  async set(key: string, value: string, ex: "EX", ttl: string): Promise<"OK">;
  async set(key: string, value: string, _ex: "EX", _ttl: string, nx?: "NX"): Promise<"OK" | null> {
    if (nx === "NX" && this.map.has(key)) return null;
    this.map.set(key, value);
    return "OK";
  }

  async get(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }

  async del(key: string): Promise<number> {
    return this.map.delete(key) ? 1 : 0;
  }
}

describe("Telegram deep-link payloads & webhook handling", () => {
  it("generates Telegram-compliant deep-link codes under 64 chars with no dots", () => {
    const code = generateTelegramLinkCode();
    expect(isValidTelegramStartPayload(code)).toBe(true);
    expect(code).not.toContain(".");
    expect(code.length).toBeLessThanOrEqual(64);

    const url = buildTelegramDeepLink("first_cup_tech_bot", code);
    expect(url).toBe(`https://t.me/first_cup_tech_bot?start=${code}`);
  });

  it("links chat and sends confirmation when /start carries a valid token", async () => {
    const linked: Array<{ userId: string; chatId: string; username: string | undefined }> = [];
    const replies: Array<{ chatId: string; text: string }> = [];

    const service = createDeliveryService({
      store: new MemoryStore(),
      verifyLinkToken: async (token) =>
        token === "fc_valid123"
          ? { valid: true, userId: "user_42" }
          : { valid: false, reason: "Invalid" },
      linkChat: async (userId, chatId, username) => {
        linked.push({ userId, chatId, username });
      },
      sendReply: async (chatId, text) => {
        replies.push({ chatId, text });
      },
    });

    const result = await service.handleTelegramWebhook({
      update_id: 1001,
      message: {
        chat: { id: 987654321 },
        text: "/start fc_valid123",
        from: { username: "atik_dev" },
      },
    });

    expect(result).toEqual({ ok: true });
    expect(linked).toEqual([{ userId: "user_42", chatId: "987654321", username: "atik_dev" }]);
    expect(replies.length).toBe(1);
    expect(replies[0]?.text).toContain("Connected to First Cup Tech");
  });

  it("rejects invalid /start tokens without linking and sends retry guidance", async () => {
    const linked: string[] = [];
    const replies: string[] = [];

    const service = createDeliveryService({
      store: new MemoryStore(),
      verifyLinkToken: async () => ({ valid: false, reason: "Link token not found" }),
      linkChat: async (userId) => {
        linked.push(userId);
      },
      sendReply: async (_chatId, text) => {
        replies.push(text);
      },
    });

    await service.handleTelegramWebhook({
      update_id: 1002,
      message: {
        chat: { id: 987654321 },
        text: "/start fc_expired",
      },
    });

    expect(linked).toEqual([]);
    expect(replies.length).toBe(1);
    expect(replies[0]).toContain("expired or is invalid");
  });
});
