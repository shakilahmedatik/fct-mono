import { beforeEach, describe, expect, it } from "bun:test";
import { HTTPException } from "hono/http-exception";
import type { IdempotencyStore } from "../../lib/idempotency";
import type { enqueueDigestGeneration } from "../../lib/queue-client";
import type { digestRepository } from "./repository";
import {
  TRIGGER_COOLDOWN_SECONDS as COOLDOWN_SECONDS,
  canTriggerGeneration,
  createDigestService,
  triggerJobId,
} from "./service";

/**
 * In-memory Redis stand-in with real `SET key value EX seconds NX` semantics.
 */
class FakeStore implements IdempotencyStore {
  status = "wait";
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();

  private live(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  async set(
    key: string,
    value: string,
    secondsToken: "EX",
    seconds: string,
    nx: "NX",
  ): Promise<"OK" | null>;
  async set(key: string, value: string, secondsToken: "EX", seconds: string): Promise<"OK">;
  async set(
    key: string,
    value: string,
    _ex: "EX",
    seconds: string,
    nx?: "NX",
  ): Promise<"OK" | null> {
    if (nx === "NX" && this.live(key)) return null;
    this.entries.set(key, { value, expiresAt: Date.now() + Number(seconds) * 1000 });
    return "OK";
  }

  async get(key: string) {
    return this.live(key)?.value ?? null;
  }

  async del(key: string) {
    return this.entries.delete(key) ? 1 : 0;
  }

  async ping() {
    return "PONG";
  }

  reset() {
    this.entries.clear();
  }
}

// ── Fixtures ────────────────────────────────────────────────────────────────

type MockDigest = { id: string; userId: string | null; isMaster: boolean };
const VICTIM_DIGEST: MockDigest = { id: "digest-victim", userId: "victim", isMaster: false };
const ATTACKER_DIGEST: MockDigest = { id: "digest-attacker", userId: "attacker", isMaster: false };
const MASTER_DIGEST: MockDigest = { id: "digest-master", userId: null, isMaster: true };

const DIGESTS = new Map<string, MockDigest>([
  [VICTIM_DIGEST.id, VICTIM_DIGEST],
  [ATTACKER_DIGEST.id, ATTACKER_DIGEST],
  [MASTER_DIGEST.id, MASTER_DIGEST],
]);

const createdFeedback: Record<string, unknown>[] = [];
/** What the real producer would have written into Redis. */
const queueAdds: {
  name: string;
  data: Record<string, unknown>;
  options: Record<string, unknown>;
}[] = [];

const store = new FakeStore();

const service = createDigestService({
  // Mirrors the real repository.
  repository: {
    async findOwnershipById(id: string) {
      return DIGESTS.get(id) ?? null;
    },
    async findById(id: string) {
      return DIGESTS.get(id) ?? null;
    },
    async findDigestItemOwnedBy(itemId: string, userId: string) {
      // `item-attacker` belongs to the attacker's own digest.
      if (itemId === "item-attacker") return { id: itemId, digestId: ATTACKER_DIGEST.id, userId };
      if (itemId === "item-victim") {
        return { id: itemId, digestId: VICTIM_DIGEST.id, userId: "victim" };
      }
      return null;
    },
    async createFeedback(data: Record<string, unknown>) {
      createdFeedback.push(data);
      return data;
    },
  } as unknown as typeof digestRepository,
  // Mirrors the real producer in lib/queue-client.ts: `jobId` is an option and
  // is stripped out of the payload written to Redis.
  enqueue: (async (data: { userId?: string; force?: boolean; jobId?: string }) => {
    const { jobId, ...payload } = data;
    queueAdds.push({
      name: "generate-digest",
      data: payload,
      options: jobId ? { jobId, attempts: 3 } : { attempts: 3 },
    });
    return { id: String(jobId ?? "generated") } as unknown as Awaited<
      ReturnType<typeof enqueueDigestGeneration>
    >;
  }) as typeof enqueueDigestGeneration,
  store,
});

beforeEach(() => {
  createdFeedback.length = 0;
  queueAdds.length = 0;
  store.reset();
});

async function statusOf(run: () => Promise<unknown>): Promise<number> {
  try {
    await run();
    return 200;
  } catch (error) {
    if (error instanceof HTTPException) return error.status;
    throw error;
  }
}

describe("POST /digests/:id/feedback — cross-user denial", () => {
  it("refuses feedback against another user's digest", async () => {
    const status = await statusOf(() =>
      service.submitFeedback("attacker", { digestId: VICTIM_DIGEST.id, type: "helpful" }),
    );

    expect(status).toBe(404);
    expect(createdFeedback).toHaveLength(0);
  });

  it("gives a missing digest and someone else's digest the identical answer", async () => {
    const missing = await statusOf(() =>
      service.submitFeedback("attacker", { digestId: "no-such-digest", type: "helpful" }),
    );
    const stolen = await statusOf(() =>
      service.submitFeedback("attacker", { digestId: VICTIM_DIGEST.id, type: "helpful" }),
    );

    // Identical status, so the endpoint cannot be used to discover which digest
    // ids exist.
    expect(missing).toBe(stolen);
    expect(missing).toBe(404);
  });

  it("still accepts feedback on the caller's own digest", async () => {
    await service.submitFeedback("attacker", {
      digestId: ATTACKER_DIGEST.id,
      type: "not_helpful",
      note: "wrong",
    });

    expect(createdFeedback).toHaveLength(1);
    expect(createdFeedback[0]).toMatchObject({
      userId: "attacker",
      digestId: ATTACKER_DIGEST.id,
      type: "not_helpful",
    });
  });

  it("accepts feedback on a shared master digest", async () => {
    const status = await statusOf(() =>
      service.submitFeedback("anyone", { digestId: MASTER_DIGEST.id, type: "helpful" }),
    );

    expect(status).toBe(200);
    expect(createdFeedback).toHaveLength(1);
  });

  it("rejects a request with no digestId at all", async () => {
    // The body schema made `digestId` optional and the ownership check only ran
    // when the optional `digestItemId` was present, so an attacker could write a
    // row with neither field set.
    const status = await statusOf(() =>
      service.submitFeedback("attacker", { digestId: "", type: "helpful" }),
    );

    expect(status).toBe(400);
    expect(createdFeedback).toHaveLength(0);
  });

  it("rejects an item that belongs to a different digest", async () => {
    const status = await statusOf(() =>
      service.submitFeedback("attacker", {
        digestId: ATTACKER_DIGEST.id,
        digestItemId: "item-victim",
        type: "helpful",
      }),
    );

    expect(status).toBe(404);
    expect(createdFeedback).toHaveLength(0);
  });
});

describe("POST /digests/trigger — plan entitlement", () => {
  it("allows any signed-in user during Early Access (billingEnabled=false)", () => {
    expect(canTriggerGeneration("FREE", false)).toBe(true);
    expect(canTriggerGeneration("PRO", false)).toBe(true);
    expect(canTriggerGeneration(null, false)).toBe(true);
  });

  it("does not entitle the FREE plan when billing is enabled", () => {
    expect(canTriggerGeneration("FREE", true)).toBe(false);
    expect(canTriggerGeneration("PRO", true)).toBe(true);
    expect(canTriggerGeneration(null, true)).toBe(false);
    expect(canTriggerGeneration(undefined, true)).toBe(false);
    // Case-sensitive: the stored enum value is the only accepted value.
    expect(canTriggerGeneration("pro", true)).toBe(false);
  });

  it("refuses a FREE user when billing is enabled and enqueues nothing", async () => {
    const status = await statusOf(() =>
      service.triggerGeneration("free_user", "FREE", { billingEnabled: true }),
    );

    expect(status).toBe(403);
    expect(queueAdds).toHaveLength(0);
  });

  it("refuses a request with no plan information when billing is enabled", async () => {
    const status = await statusOf(() =>
      service.triggerGeneration("unknown_user", null, { billingEnabled: true }),
    );

    expect(status).toBe(403);
    expect(queueAdds).toHaveLength(0);
  });

  it("lets a FREE user trigger a run when billing is disabled", async () => {
    const result = await service.triggerGeneration("early_user", "FREE", {
      billingEnabled: false,
    });

    expect(queueAdds).toHaveLength(1);
    expect(result.jobId).toBe(triggerJobId("early_user"));
  });

  it("lets a PRO user trigger a run, with a deterministic job id", async () => {
    const result = await service.triggerGeneration("pro_user", "PRO", {
      billingEnabled: true,
    });

    expect(queueAdds).toHaveLength(1);
    expect(result.jobId).toBe(triggerJobId("pro_user"));
    expect(queueAdds[0].options.jobId).toBe(result.jobId);
    // `jobId` is an option, not job data: it must not be part of the payload
    // serialised into Redis.
    expect(queueAdds[0].data).toEqual({ userId: "pro_user", force: true });
  });

  it("refuses to stack a second run inside the cooldown window", async () => {
    await service.triggerGeneration("pro_user", "PRO");
    expect(queueAdds).toHaveLength(1);

    const status = await statusOf(() => service.triggerGeneration("pro_user", "PRO"));

    expect(status).toBe(429);
    expect(queueAdds).toHaveLength(1);
  });

  it("does not let one user's cooldown lock out another user", async () => {
    await service.triggerGeneration("pro_user", "PRO");
    await service.triggerGeneration("other_pro_user", "PRO");

    expect(queueAdds).toHaveLength(2);
  });

  it("produces the same job id within a cooldown window and a new one after", () => {
    const now = 1_800_000_000_000;
    const window = COOLDOWN_SECONDS * 1000;

    expect(triggerJobId("user-1", now)).toBe(triggerJobId("user-1", now + window - 1));
    expect(triggerJobId("user-1", now)).not.toBe(triggerJobId("user-1", now + window));
    expect(triggerJobId("user-1", now)).not.toBe(triggerJobId("user-2", now));
  });
});
