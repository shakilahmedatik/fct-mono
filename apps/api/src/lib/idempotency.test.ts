import { describe, expect, it } from "bun:test";
import { type IdempotencyStore, runIdempotently, waitForCompletion } from "./idempotency";

/**
 * An in-memory stand-in for the Redis commands the marker uses, with real
 * `SET key value EX seconds NX` semantics: a write that loses the NX race leaves
 * the stored value untouched.
 */
class FakeIdempotencyStore implements IdempotencyStore {
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();
  failWith: Error | null = null;

  private live(key: string): { value: string; expiresAt: number } | null {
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
    if (this.failWith) throw this.failWith;
    if (nx === "NX" && this.live(key)) return null;
    this.entries.set(key, { value, expiresAt: Date.now() + Number(seconds) * 1000 });
    return "OK";
  }

  async get(key: string) {
    if (this.failWith) throw this.failWith;
    return this.live(key)?.value ?? null;
  }

  async del(key: string) {
    if (this.failWith) throw this.failWith;
    return this.entries.delete(key) ? 1 : 0;
  }

  /** Test-only view of the marker value. */
  peek(key: string) {
    return this.live(key)?.value ?? null;
  }

  ttlSeconds(key: string) {
    const entry = this.live(key);
    return entry ? Math.round((entry.expiresAt - Date.now()) / 1000) : null;
  }
}

const DONE_TTL = 60 * 60 * 24 * 7;
const PROCESSING_TTL = 60;

describe("runIdempotently — a completed event", () => {
  it("marks the event done only after the write succeeds", async () => {
    const store = new FakeIdempotencyStore();
    let applied = 0;

    const outcome = await runIdempotently(
      store,
      "paddle:event:evt_1",
      { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL },
      async () => {
        applied += 1;
      },
    );

    expect(outcome).toBe("processed");
    expect(applied).toBe(1);
    expect(store.peek("paddle:event:evt_1")).toBe("done");
  });

  it("treats a later delivery of the same event as a duplicate", async () => {
    const store = new FakeIdempotencyStore();
    let applied = 0;
    const work = async () => {
      applied += 1;
    };
    const options = { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL };

    expect(await runIdempotently(store, "paddle:event:evt_2", options, work)).toBe("processed");
    expect(await runIdempotently(store, "paddle:event:evt_2", options, work)).toBe("duplicate");
    expect(applied).toBe(1);
  });
});

describe("runIdempotently — a failed write must stay retryable", () => {
  it("releases the claim when the write throws, so the retry is applied", async () => {
    const store = new FakeIdempotencyStore();
    const key = "paddle:event:evt_3";
    const options = { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL };

    let attempts = 0;
    const flakyWrite = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("postgres connection terminated");
    };

    // First delivery fails after the claim was taken.
    await expect(runIdempotently(store, key, options, flakyWrite)).rejects.toThrow(
      "postgres connection terminated",
    );

    // The claim must be gone: leaving it behind is exactly what made the
    // retry return `duplicate` and silently drop the paid upgrade.
    expect(store.peek(key)).toBeNull();

    // Paddle's retry now runs the write instead of being deduped away.
    expect(await runIdempotently(store, key, options, flakyWrite)).toBe("processed");
    expect(attempts).toBe(2);
    expect(store.peek(key)).toBe("done");
  });

  it("never reports success for an event that has not been written yet", async () => {
    const store = new FakeIdempotencyStore();
    const key = "paddle:event:evt_4";

    // Another caller holds the in-flight marker.
    await store.set(key, "processing", "EX", String(PROCESSING_TTL), "NX");

    let applied = 0;
    const outcome = await runIdempotently(
      store,
      key,
      { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL, waitMs: 150 },
      async () => {
        applied += 1;
      },
    );

    expect(outcome).toBe("in-flight");
    expect(outcome).not.toBe("duplicate");
    expect(applied).toBe(0);
  });

  it("does not release another caller's marker when its own work fails", async () => {
    const store = new FakeIdempotencyStore();
    const key = "paddle:event:evt_5";

    await store.set(key, "processing", "EX", String(PROCESSING_TTL), "NX");

    // The duplicate's own attempt fails; the original holder's marker stands.
    const outcome = await runIdempotently(
      store,
      key,
      { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL, waitMs: 50 },
      async () => {
        throw new Error("boom");
      },
    );

    expect(outcome).toBe("in-flight");
    expect(store.peek(key)).toBe("processing");
  });
});

describe("runIdempotency — concurrent duplicate that finishes in time", () => {
  it("becomes a duplicate once the original commits", async () => {
    const store = new FakeIdempotencyStore();
    const key = "paddle:event:evt_6";
    await store.set(key, "processing", "EX", String(PROCESSING_TTL), "NX");

    // The original holder commits while the duplicate is waiting.
    setTimeout(() => {
      void store.set(key, "done", "EX", String(DONE_TTL));
    }, 40);

    const outcome = await runIdempotently(
      store,
      key,
      { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL, waitMs: 2_000 },
      async () => {
        throw new Error("must not run");
      },
    );

    expect(outcome).toBe("duplicate");
  });

  it("takes over the work when the previous marker expired without committing", async () => {
    const store = new FakeIdempotencyStore();
    const key = "paddle:event:evt_7";
    // A stale marker whose TTL has already elapsed.
    await store.set(key, "processing", "EX", "0", "NX");

    let applied = 0;
    const outcome = await runIdempotently(
      store,
      key,
      { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL, waitMs: 50 },
      async () => {
        applied += 1;
      },
    );

    expect(outcome).toBe("processed");
    expect(applied).toBe(1);
  });
});

describe("runIdempotently — Redis being unavailable must not block billing", () => {
  it("runs the work without deduplication and does not throw", async () => {
    const store = new FakeIdempotencyStore();
    store.failWith = new Error("CONNECTION_BROKEN");

    let applied = 0;
    const outcome = await runIdempotently(
      store,
      "paddle:event:evt_8",
      { doneTtlSeconds: DONE_TTL },
      async () => {
        applied += 1;
      },
    );

    expect(outcome).toBe("processed");
    expect(applied).toBe(1);
  });
});

describe("marker lifetimes", () => {
  it("holds a short `processing` marker during the write and a long `done` one after", async () => {
    const store = new FakeIdempotencyStore();
    const key = "paddle:event:evt_9";
    let ttlWhileInFlight: number | null = null;

    const outcome = await runIdempotently(
      store,
      key,
      { doneTtlSeconds: DONE_TTL, processingTtlSeconds: PROCESSING_TTL },
      async () => {
        // Mid-write the marker must NOT read as done, or a crash here would
        // leave the event looking handled.
        expect(store.peek(key)).toBe("processing");
        ttlWhileInFlight = store.ttlSeconds(key);
      },
    );

    expect(outcome).toBe("processed");
    expect(ttlWhileInFlight).not.toBeNull();
    expect(ttlWhileInFlight as unknown as number).toBeLessThanOrEqual(PROCESSING_TTL);
    expect(store.peek(key)).toBe("done");
    expect(store.ttlSeconds(key)).toBeGreaterThan(PROCESSING_TTL);
  });
});

describe("waitForCompletion", () => {
  it("reports `missing` for an absent key", async () => {
    const store = new FakeIdempotencyStore();
    expect(await waitForCompletion(store, "nope", 50)).toBe("missing");
  });

  it("reports `processing` once the grace period elapses", async () => {
    const store = new FakeIdempotencyStore();
    await store.set("busy", "processing", "EX", "60", "NX");
    expect(await waitForCompletion(store, "busy", 120, 20)).toBe("processing");
  });
});
