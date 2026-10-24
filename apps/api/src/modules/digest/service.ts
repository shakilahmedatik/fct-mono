import type { FeedbackType } from "@repo/shared-types/enums";
import { HTTPException } from "hono/http-exception";
import { enqueueDigestGeneration } from "../../lib/queue-client";
import { redis } from "../../lib/redis";
import { logger } from "../../middleware/logger";
import { type DigestFilters, digestRepository } from "./repository";

/**
 * Plans allowed to request an on-demand digest run.
 *
 * `POST /digests/trigger` enqueues a complete LLM + TTS pipeline, so it is not a
 * free action: any authenticated account could previously call it, on any plan,
 * and each accepted call became three paid jobs (`attempts: 3`) because the job
 * id was not deterministic. The `FREE` plan is deliberately NOT entitled.
 */
const ENTITLED_TRIGGER_PLANS = new Set(["PRO"]);

/**
 * Minimum spacing between two manual runs for the same user.
 *
 * One run is already in flight for this long; a second click inside the window
 * is refused rather than queued.
 */
export const TRIGGER_COOLDOWN_SECONDS = 300;

export function canTriggerGeneration(plan: string | null | undefined): boolean {
  return typeof plan === "string" && ENTITLED_TRIGGER_PLANS.has(plan);
}

/**
 * Deterministic BullMQ job id for a manual run.
 *
 * BullMQ refuses to add two jobs with the same id, so repeated triggers inside
 * one cooldown window collapse onto a single job instead of stacking up paid
 * runs — which also stops `attempts: 3` from turning one HTTP click into three
 * jobs.
 */
export function triggerJobId(userId: string, now: number = Date.now()): string {
  const window = Math.floor(now / (TRIGGER_COOLDOWN_SECONDS * 1000));
  return `manual-trigger-${userId}-${window}`;
}

/**
 * Collaborators the service needs.
 *
 * They are injected rather than imported directly so the two security-critical
 * paths — the feedback ownership check and the trigger entitlement — can be
 * exercised against fakes. A Bun module mock cannot do this: `app.ts` already
 * imports the real repository, so the mock is registered too late to replace the
 * reference the service captured at load time.
 */
export type DigestDependencies = {
  repository: typeof digestRepository;
  enqueue: typeof enqueueDigestGeneration;
  store: {
    set(key: string, value: string, ex: "EX", seconds: string, nx: "NX"): Promise<"OK" | null>;
    del(key: string): Promise<unknown>;
  };
};

export function createDigestService(deps: DigestDependencies) {
  const { repository, enqueue, store } = deps;

  return {
    async getUserDigests(userId: string, limit = 10, offset = 0, filters: DigestFilters = {}) {
      return repository.findUserDigests(userId, limit, offset, filters);
    },

    async getLatestDigest(userId: string) {
      return repository.findLatestUserDigest(userId);
    },

    async getLatestMasterDigest() {
      return repository.findLatestMasterDigest();
    },

    async getDigestById(id: string, userId: string) {
      const digest = await repository.findById(id);
      // These were generic `Error`s, so Hono's default handler turned a missing
      // digest and a forbidden one into a 500. They are now the correct status.
      if (!digest) {
        throw new HTTPException(404, { message: "Digest not found" });
      }
      if (digest.userId && digest.userId !== userId) {
        throw new HTTPException(403, {
          message: "Forbidden: this digest belongs to another user",
        });
      }
      return digest;
    },

    async submitFeedback(
      userId: string,
      data: { digestId: string; digestItemId?: string; type: FeedbackType; note?: string },
    ) {
      // `digestId` used to be optional, and the only ownership check in the
      // whole path ran against `digestItemId` — which was optional too. Sending
      // neither field therefore wrote a feedback row attributed to an attacker
      // against an arbitrary digest. The digest is now always resolved, and
      // always checked.
      if (!data.digestId) {
        throw new HTTPException(400, { message: "digestId is required" });
      }

      const digest = await repository.findOwnershipById(data.digestId);
      // A missing digest and someone else's digest produce the identical
      // response, so this endpoint cannot be used to probe which digest ids
      // exist.
      if (!digest) {
        throw new HTTPException(404, { message: "Digest not found" });
      }
      if (digest.userId !== userId && !digest.isMaster) {
        throw new HTTPException(404, { message: "Digest not found" });
      }

      // The item, when given, must belong to the very digest that was
      // authorised.
      if (data.digestItemId) {
        const owned = await repository.findDigestItemOwnedBy(data.digestItemId, userId);
        if (!owned || owned.digestId !== data.digestId) {
          throw new HTTPException(404, { message: "Digest item not found" });
        }
      }

      return repository.createFeedback({
        id: crypto.randomUUID(),
        userId,
        digestId: data.digestId,
        digestItemId: data.digestItemId,
        type: data.type,
        note: data.note,
      });
    },

    async triggerGeneration(userId: string, plan: string | null | undefined) {
      if (!canTriggerGeneration(plan)) {
        throw new HTTPException(403, {
          message:
            "On-demand digest generation requires a PRO subscription. Upgrade your plan to trigger a run.",
        });
      }

      // In-flight cooldown. Without it, repeated clicks stack up runs; with a
      // deterministic job id inside the same window they collapse into one.
      const cooldownKey = `digest:trigger:${userId}`;
      let claimed = false;
      try {
        const result = await store.set(
          cooldownKey,
          "1",
          "EX",
          String(TRIGGER_COOLDOWN_SECONDS),
          "NX",
        );
        claimed = result === "OK";
      } catch (error) {
        // A Redis outage must not open the paid pipeline to every caller. Fail
        // closed here: the run is refused rather than run unthrottled.
        logger.error(
          { err: error instanceof Error ? error.message : String(error), userId },
          "Could not check the digest trigger cooldown; refusing the run",
        );
        throw new HTTPException(503, {
          message: "Digest generation is temporarily unavailable. Please retry shortly.",
        });
      }

      if (!claimed) {
        throw new HTTPException(429, {
          message: `A digest run is already in progress. Try again in ${Math.ceil(TRIGGER_COOLDOWN_SECONDS / 60)} minutes.`,
        });
      }

      try {
        const job = await enqueue({
          userId,
          force: true,
          jobId: triggerJobId(userId),
        });
        return { jobId: job.id, message: "Digest generation queued" };
      } catch (error) {
        // The run was never accepted, so release the cooldown instead of
        // locking the user out of a feature they never used.
        await store.del(cooldownKey).catch((delError: unknown) => {
          logger.warn(
            { err: delError instanceof Error ? delError.message : String(delError), userId },
            "Could not release the digest trigger cooldown after a failed enqueue",
          );
        });
        throw error;
      }
    },
  };
}

export const digestService = createDigestService({
  repository: digestRepository,
  enqueue: enqueueDigestGeneration,
  store: redis,
});
