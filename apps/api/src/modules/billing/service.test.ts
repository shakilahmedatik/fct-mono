import { beforeEach, describe, expect, it, mock } from "bun:test";

/**
 * A minimal Redis stand-in with real `SET key value EX seconds NX` semantics,
 * installed before the service under test is imported.
 */
class FakeRedis {
  status = "wait";
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();
  failWith: Error | null = null;

  private live(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  async set(key: string, value: string, _ex: "EX", seconds: string, nx?: "NX") {
    if (this.failWith) throw this.failWith;
    if (nx === "NX" && this.live(key)) return null;
    this.entries.set(key, { value, expiresAt: Date.now() + Number(seconds) * 1000 });
    return "OK" as const;
  }

  async get(key: string) {
    if (this.failWith) throw this.failWith;
    return this.live(key)?.value ?? null;
  }

  async del(key: string) {
    if (this.failWith) throw this.failWith;
    return this.entries.delete(key) ? 1 : 0;
  }

  async ping() {
    return "PONG";
  }

  async eval() {
    return 1;
  }

  async quit() {
    return "OK";
  }

  /** Test-only: clear every marker so each case starts from a clean store. */
  reset() {
    this.entries.clear();
    this.failWith = null;
  }
}

const redis = new FakeRedis();

const subscriptionWrites: { userId: string; data: Record<string, unknown> }[] = [];
let failNextWrite = false;

mock.module("../../lib/redis", () => ({ redis, bullRedis: redis, closeRedis: async () => {} }));

const mockRepository = {
  async updateSubscription(userId: string, data: Record<string, unknown>) {
    if (failNextWrite) {
      failNextWrite = false;
      throw new Error("ECONNRESET: connection terminated unexpectedly");
    }
    subscriptionWrites.push({ userId, data });
    return { id: userId };
  },
  async findByPaddleSubscriptionId(id: string) {
    return id === "sub_known" ? { id: "user_from_subscription" } : null;
  },
};

mock.module("./repository", () => ({
  billingRepository: mockRepository,
}));

import type { IdempotencyStore } from "../../lib/idempotency";
import type { billingRepository } from "./repository";

const { createBillingService, EventInFlightError } = await import("./service");
const billingService = createBillingService({
  repository: mockRepository as unknown as typeof billingRepository,
  store: redis as unknown as IdempotencyStore,
});

const ACTIVATION_EVENT = {
  event_type: "subscription.created",
  event_id: "evt_paid_upgrade",
  data: {
    custom_data: { userId: "user_paying" },
    customer_id: "ctm_1",
    id: "sub_1",
  },
};

beforeEach(() => {
  subscriptionWrites.length = 0;
  failNextWrite = false;
  redis.reset();
});

describe("Paddle webhook deduplication", () => {
  it("applies a paid upgrade once and dedupes a genuine replay", async () => {
    const first = await billingService.handlePaddleWebhook(ACTIVATION_EVENT);
    expect(first).toEqual({ received: true, handled: true });
    expect(subscriptionWrites).toHaveLength(1);
    expect(subscriptionWrites[0].data.plan).toBe("PRO");

    const replay = await billingService.handlePaddleWebhook(ACTIVATION_EVENT);
    expect(replay).toEqual({ received: true, handled: false, duplicate: true });
    expect(subscriptionWrites).toHaveLength(1);
  });

  it("leaves the event retryable when the database write fails", async () => {
    // First delivery: Postgres dies after the claim was taken.
    failNextWrite = true;
    await expect(billingService.handlePaddleWebhook(ACTIVATION_EVENT)).rejects.toThrow(
      "ECONNRESET",
    );
    expect(subscriptionWrites).toHaveLength(0);

    // The claim must be gone. Previously it stayed set, so Paddle's retry came
    // back as `{ duplicate: true }` and the user's plan silently stayed FREE —
    // no error, no reconciliation, no money.
    expect(await redis.get("paddle:event:evt_paid_upgrade")).toBeNull();

    // Paddle redelivers: this time the write lands.
    const retry = await billingService.handlePaddleWebhook(ACTIVATION_EVENT);
    expect(retry).toEqual({ received: true, handled: true });
    expect(subscriptionWrites).toHaveLength(1);
    expect(subscriptionWrites[0].userId).toBe("user_paying");
    expect(subscriptionWrites[0].data.plan).toBe("PRO");
  });

  it("asks Paddle to redeliver when the same event is still in flight", async () => {
    // Another replica holds the claim and is mid-write.
    await redis.set("paddle:event:evt_paid_upgrade", "processing", "EX", "60", "NX");

    const outcome = await billingService
      .handlePaddleWebhook(ACTIVATION_EVENT)
      .catch((error: unknown) => error);

    // The route turns this into a 500, which is what makes Paddle retry.
    expect(outcome).toBeInstanceOf(EventInFlightError);
    expect(subscriptionWrites).toHaveLength(0);
  });

  it("does not block billing when Redis is unavailable", async () => {
    redis.failWith = new Error("CONNECTION_BROKEN");

    const result = await billingService.handlePaddleWebhook(ACTIVATION_EVENT);

    expect(result).toEqual({ received: true, handled: true });
    expect(subscriptionWrites).toHaveLength(1);
  });

  it("applies an event that carries no id at all", async () => {
    const result = await billingService.handlePaddleWebhook({
      event_type: "subscription.created",
      data: ACTIVATION_EVENT.data,
    });

    expect(result).toEqual({ received: true, handled: true });
    expect(subscriptionWrites).toHaveLength(1);
  });

  it("acknowledges an unhandled event type without touching the database", async () => {
    const result = await billingService.handlePaddleWebhook({
      event_type: "subscription.trialing",
      event_id: "evt_other",
      data: {},
    });

    expect(result).toEqual({ received: true, handled: false });
    expect(subscriptionWrites).toHaveLength(0);
  });
});

describe("Paddle cancellation", () => {
  it("downgrades the plan to FREE and dedupes the replay", async () => {
    const event = {
      event_type: "subscription.canceled",
      event_id: "evt_canceled",
      data: { id: "sub_known" },
    };

    expect(await billingService.handlePaddleWebhook(event)).toEqual({
      received: true,
      handled: true,
    });
    expect(subscriptionWrites[0].data.plan).toBe("FREE");

    expect(await billingService.handlePaddleWebhook(event)).toEqual({
      received: true,
      handled: false,
      duplicate: true,
    });
    expect(subscriptionWrites).toHaveLength(1);
  });
});
