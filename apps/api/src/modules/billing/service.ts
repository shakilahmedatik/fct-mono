import { type IdempotencyStore, runIdempotently } from "../../lib/idempotency";
import { redis } from "../../lib/redis";
import { logger } from "../../middleware/logger";
import { billingRepository } from "./repository";

/** Events this application knows how to act on. Anything else is acknowledged and ignored. */
const HANDLED_EVENTS = new Set([
  "subscription.created",
  "subscription.activated",
  "subscription.canceled",
  "subscription.past_due",
]);

const EVENT_DEDUPE_TTL_SECONDS = 60 * 60 * 24 * 7;

/**
 * Thrown when a second delivery of the same event arrives while the first is
 * still being written.
 *
 * The route turns this into a 500, which is exactly what makes Paddle redeliver:
 * reporting success here would acknowledge an event whose subscription write has
 * not happened yet, and the paid upgrade would be lost.
 */
export class EventInFlightError extends Error {
  constructor(eventId: string) {
    super(`Paddle event ${eventId} is still being processed`);
    this.name = "EventInFlightError";
  }
}

export type PaddleEvent = {
  event_type: string;
  event_id?: string;
  data: Record<string, unknown>;
};

/**
 * Collaborators the service needs.
 *
 * Injected rather than imported directly so the dedupe-marker behaviour can be
 * exercised against fakes. A Bun module mock cannot do this: `app.ts` already
 * imports the real repository and Redis client, so the mock is registered too
 * late to replace the references captured at load time.
 */
export type BillingDependencies = {
  repository: typeof billingRepository;
  store: IdempotencyStore;
};

export function createBillingService(deps: BillingDependencies) {
  const { repository, store } = deps;

  const applyEvent = async (event: PaddleEvent): Promise<void> => {
    const { event_type, data } = event;

    switch (event_type) {
      case "subscription.created":
      case "subscription.activated": {
        const customData = (data.custom_data || {}) as Record<string, string>;
        const userId = customData.userId || customData.user_id;

        if (!userId) {
          logger.warn(
            { eventType: event_type },
            "Paddle event without a user id; nothing to update",
          );
          break;
        }

        await repository.updateSubscription(userId, {
          paddleCustomerId: data.customer_id ? String(data.customer_id) : undefined,
          paddleSubscriptionId: data.id ? String(data.id) : undefined,
          subscriptionStatus: "active",
          plan: "PRO",
        });
        break;
      }
      case "subscription.canceled": {
        const user = await repository.findByPaddleSubscriptionId(String(data.id));
        if (user) {
          await repository.updateSubscription(user.id, {
            subscriptionStatus: "canceled",
            plan: "FREE",
          });
        }
        break;
      }
      case "subscription.past_due": {
        const user = await repository.findByPaddleSubscriptionId(String(data.id));
        if (user) {
          await repository.updateSubscription(user.id, {
            subscriptionStatus: "past_due",
          });
        }
        break;
      }
      default:
        break;
    }
  };

  return {
    async handlePaddleWebhook(event: PaddleEvent, options: { eventId?: string } = {}) {
      const { event_type } = event;
      const eventId = options.eventId ?? event.event_id;

      if (!HANDLED_EVENTS.has(event_type)) {
        logger.info({ eventType: event_type }, "Ignoring unhandled Paddle event type");
        return { received: true, handled: false };
      }

      // Paddle retries webhooks, so applying the same event twice must be a
      // no-op. The claim is deliberately two-state: the event is only recorded
      // as handled once the database write has committed, and a failed write
      // deletes the claim so the retry is actually applied. Claiming before the
      // write meant a transient database error silently downgraded a paying
      // customer to FREE — the retry came back as `duplicate` and was dropped.
      if (!eventId) {
        await applyEvent(event);
        return { received: true, handled: true };
      }

      const outcome = await runIdempotently(
        store,
        `paddle:event:${eventId}`,
        { doneTtlSeconds: EVENT_DEDUPE_TTL_SECONDS },
        () => applyEvent(event),
        { label: "paddle-event", log: logger },
      );

      if (outcome === "duplicate") {
        return { received: true, handled: false, duplicate: true };
      }

      if (outcome === "in-flight") {
        // Retryable: the route answers 500 so Paddle delivers the event again.
        throw new EventInFlightError(eventId);
      }

      return { received: true, handled: true };
    },
  };
}

export const billingService = createBillingService({ repository: billingRepository, store: redis });
