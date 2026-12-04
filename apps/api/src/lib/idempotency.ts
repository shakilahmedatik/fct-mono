import { logger } from "../middleware/logger";

/**
 * The subset of the Redis client this module needs.
 *
 * Typed structurally so the behaviour can be unit-tested against a fake without
 * standing up a Redis server. The `set` overloads mirror ioredis's own `EX`/`NX`
 * signatures exactly, so the real client satisfies this without a cast.
 */
export type IdempotencyStore = {
  set(
    key: string,
    value: string,
    secondsToken: "EX",
    seconds: string,
    nx: "NX",
  ): Promise<"OK" | null>;
  set(key: string, value: string, secondsToken: "EX", seconds: string): Promise<"OK">;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<number>;
};

/**
 * Marker values.
 *
 * A single boolean marker is what made this unsafe: claiming the event *before*
 * the database write meant a failed write still looked "already processed" to
 * every later retry, so a paid upgrade was silently dropped with no error and
 * no reconciliation. The write only marks the event `done` once it has actually
 * committed, and any failure removes the marker so the sender can retry.
 */
const MARKER_PROCESSING = "processing";
const MARKER_DONE = "done";

/**
 * Short TTL for the in-flight marker.
 *
 * It only has to outlive the work itself; if the process dies mid-write the
 * marker must not survive, or the event would be stuck "processing" and only
 * recoverable by hand.
 */
export const DEFAULT_PROCESSING_TTL_SECONDS = 60;

export type ClaimResult =
  /** This caller owns the work and must commit or release it. */
  | { status: "claimed" }
  /** The work already completed; the caller must not redo it. */
  | { status: "duplicate" }
  /**
   * Another caller holds the marker. It may be mid-write, or the marker may
   * have expired between the SET and the GET — both are resolved by
   * {@link waitForCompletion} rather than being reported as success.
   */
  | { status: "in-flight" };

export async function claimIdempotencyKey(
  store: IdempotencyStore,
  key: string,
  processingTtlSeconds = DEFAULT_PROCESSING_TTL_SECONDS,
): Promise<ClaimResult> {
  const claimed = await store.set(key, MARKER_PROCESSING, "EX", String(processingTtlSeconds), "NX");

  if (claimed === "OK") {
    return { status: "claimed" };
  }

  const current = await store.get(key);

  return { status: current === MARKER_DONE ? "duplicate" : "in-flight" };
}

/**
 * Promote the marker to `done` after the write has committed.
 */
export async function completeIdempotencyKey(
  store: IdempotencyStore,
  key: string,
  doneTtlSeconds: number,
): Promise<void> {
  await store.set(key, MARKER_DONE, "EX", String(doneTtlSeconds));
}

/**
 * Drop the marker so the sender's retry is processed instead of deduped away.
 */
export async function releaseIdempotencyKey(store: IdempotencyStore, key: string): Promise<void> {
  await store.del(key);
}

export type WaitOutcome = "done" | "processing" | "missing";

/**
 * Give an in-flight duplicate a short grace period.
 *
 * The duplicate is deliberately NOT reported as success while the original is
 * still working: claiming success there is what silently dropped paid upgrades.
 * If the original finishes in time the duplicate is a true duplicate; if not,
 * the caller must fail retryably so the sender comes back.
 */
export async function waitForCompletion(
  store: IdempotencyStore,
  key: string,
  timeoutMs: number,
  intervalMs = 100,
): Promise<WaitOutcome> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const current = await store.get(key);
    if (current === MARKER_DONE) return "done";
    if (current === null) return "missing";

    if (Date.now() >= deadline) return "processing";

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export type IdempotentResult = "processed" | "duplicate" | "in-flight";

/**
 * Run `work` at most once per key, and only mark it done once `work` has
 * succeeded.
 *
 * - work succeeds      -> marker becomes `done` (long TTL)
 * - work throws        -> marker is deleted, so the sender's retry runs again
 * - duplicate, done    -> `duplicate`
 * - duplicate, running -> briefly wait, then `in-flight` (never `duplicate`)
 * - Redis unavailable  -> run anyway; the work is idempotent, and a billing or
 *                         delivery outage must not be caused by a Redis outage
 */
export async function runIdempotently(
  store: IdempotencyStore,
  key: string,
  options: {
    doneTtlSeconds: number;
    processingTtlSeconds?: number;
    waitMs?: number;
  },
  work: () => Promise<void>,
  context: { label: string; log: typeof logger } = { label: "idempotency", log: logger },
): Promise<IdempotentResult> {
  const { doneTtlSeconds, processingTtlSeconds, waitMs = 2_000 } = options;
  const { label, log } = context;

  let claim: ClaimResult;
  try {
    claim = await claimIdempotencyKey(store, key, processingTtlSeconds);
  } catch (error) {
    // Fail open: losing deduplication is recoverable, blocking billing on a
    // Redis outage is not.
    log.warn(
      { err: error instanceof Error ? error.message : String(error), key, label },
      "Idempotency store unavailable; continuing without deduplication",
    );
    await work();
    return "processed";
  }

  if (claim.status === "duplicate") {
    log.info({ key, label }, "Duplicate event already processed");
    return "duplicate";
  }

  if (claim.status === "in-flight") {
    let outcome: WaitOutcome;
    try {
      outcome = await waitForCompletion(store, key, waitMs);
    } catch (error) {
      log.warn(
        { err: error instanceof Error ? error.message : String(error), key, label },
        "Could not read the in-flight marker; treating the event as retryable",
      );
      return "in-flight";
    }

    if (outcome === "done") {
      log.info({ key, label }, "Duplicate event already processed");
      return "duplicate";
    }

    if (outcome === "processing") {
      log.warn({ key, label }, "Event is still in flight; asking the sender to retry");
      return "in-flight";
    }

    // The marker expired without committing, so the event was never applied.
    // Claim it and do the work now rather than dropping it.
    try {
      claim = await claimIdempotencyKey(store, key, processingTtlSeconds);
    } catch (error) {
      log.warn(
        { err: error instanceof Error ? error.message : String(error), key, label },
        "Idempotency store unavailable; continuing without deduplication",
      );
      await work();
      return "processed";
    }

    if (claim.status === "duplicate") {
      log.info({ key, label }, "Duplicate event already processed");
      return "duplicate";
    }
    if (claim.status === "in-flight") {
      log.warn({ key, label }, "Event is still in flight; asking the sender to retry");
      return "in-flight";
    }
  }

  try {
    await work();
  } catch (error) {
    // The work did not happen, so the event must NOT be recorded as handled.
    // Deleting the marker is what makes the sender's retry effective.
    try {
      await releaseIdempotencyKey(store, key);
    } catch (releaseError) {
      log.error(
        {
          err: releaseError instanceof Error ? releaseError.message : String(releaseError),
          key,
          label,
        },
        "Could not release the idempotency marker after a failed write",
      );
    }
    throw error;
  }

  try {
    await completeIdempotencyKey(store, key, doneTtlSeconds);
  } catch (error) {
    // The write landed but the marker could not be persisted. Failing loudly
    // here is correct: the sender retries, and because the subscription write is
    // idempotent the retry is harmless.
    log.error(
      { err: error instanceof Error ? error.message : String(error), key, label },
      "Could not mark the event as processed; the sender will retry",
    );
    throw error;
  }

  return "processed";
}
