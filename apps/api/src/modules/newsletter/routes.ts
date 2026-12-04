import { zValidator } from "@hono/zod-validator";
import { db, schema } from "@repo/db";
import { newsletterSubscribeSchema } from "@repo/shared-types/validators";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { rateLimiter } from "../../middleware/rate-limiter";

/**
 * Public, unauthenticated write endpoints.
 *
 * These had no throttle of their own — the global 120/min limiter was the only
 * thing in front of them, which is not enough to stop an address-harvesting or
 * mail-bomb run. Five per hour per IP is generous for a real signup and cheap
 * to abuse past.
 */
const SUBSCRIBE_LIMIT = { limit: 5, windowSec: 60 * 60 };
const UNSUBSCRIBE_LIMIT = { limit: 20, windowSec: 60 * 60 };

export const newsletterRouter = new Hono()
  .post(
    "/subscribe",
    rateLimiter(SUBSCRIBE_LIMIT.limit, SUBSCRIBE_LIMIT.windowSec, {
      scope: "newsletter-subscribe",
    }),
    zValidator("json", newsletterSubscribeSchema),
    async (c) => {
      const { email } = c.req.valid("json");
      // Normalise so `Bob@x.com` and `bob@x.com` cannot become two rows for
      // the same mailbox.
      const normalizedEmail = email.trim().toLowerCase();

      // The insert no longer carries an upsert that forces `status: "active"`.
      // That clause silently reversed an opt-out: anyone who knew an address
      // could "subscribe" it and start delivering mail to somebody who had
      // explicitly asked to stop. The conflict is now left alone and the
      // existing row decides the answer.
      const inserted = await db
        .insert(schema.newsletterSubscribers)
        .values({
          id: crypto.randomUUID(),
          email: normalizedEmail,
          status: "active",
          unsubscribeToken: crypto.randomUUID(),
        })
        .onConflictDoNothing({ target: schema.newsletterSubscribers.email })
        .returning();

      if (inserted.length > 0) {
        return c.json({
          success: true,
          message: "Subscribed successfully",
          subscriberId: inserted[0].id,
        });
      }

      const [existing] = await db
        .select({
          id: schema.newsletterSubscribers.id,
          status: schema.newsletterSubscribers.status,
        })
        .from(schema.newsletterSubscribers)
        .where(eq(schema.newsletterSubscribers.email, normalizedEmail))
        .limit(1);

      // Already subscribed: idempotent success, no status change.
      if (existing?.status !== "unsubscribed") {
        return c.json({
          success: true,
          message: "Subscribed successfully",
          subscriberId: existing?.id,
        });
      }

      // Previously unsubscribed. Reacting to this request would defeat the
      // opt-out, so the row is left alone and the caller is told a fresh
      // confirmation is required rather than being told nothing happened.
      return c.json(
        {
          success: false,
          needsConfirmation: true,
          message:
            "This address previously unsubscribed, so it was not reactivated. Confirm the address from the message we send, or contact support.",
        },
        409,
      );
    },
  )
  .post(
    "/unsubscribe",
    rateLimiter(UNSUBSCRIBE_LIMIT.limit, UNSUBSCRIBE_LIMIT.windowSec, {
      scope: "newsletter-unsubscribe",
    }),
    async (c) => {
      const body = await c.req.json().catch(() => ({}));
      const { token } = body as { token?: string };
      if (!token || typeof token !== "string" || token.length < 8 || token.length > 200) {
        return c.json({ error: "A valid unsubscribe token is required" }, 400);
      }

      await db
        .update(schema.newsletterSubscribers)
        .set({ status: "unsubscribed" })
        .where(eq(schema.newsletterSubscribers.unsubscribeToken, token));

      // The same response is returned whether or not a row matched, so the
      // endpoint cannot be used to probe which tokens are valid.
      return c.json({ success: true, message: "Unsubscribed successfully" });
    },
  );
