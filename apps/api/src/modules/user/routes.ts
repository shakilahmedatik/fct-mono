import { zValidator } from "@hono/zod-validator";
import { recordAuditLog } from "@repo/db";
import { updateProfileSchema, userPreferenceSchema } from "@repo/shared-types/validators";
import { Hono } from "hono";
import { buildTelegramDeepLink, issueTelegramLinkToken } from "../../lib/telegram";
import { authGuard } from "../../middleware/auth-guard";
import type { AppBindings } from "../../types";
import { findServerOnlyProfileFields, SERVER_ONLY_FIELD_ERROR } from "./profile-fields";
import { userService } from "./service";

/**
 * Fields a profile update must never accept, whatever the shared schema says.
 *
 * The shared `updateProfileSchema` lives outside this app, so it is not trusted
 * here: this check runs against the raw parsed body as well as the validated
 * one, and rejects the field even if the schema is later relaxed or removed.
 */
export const userRouter = new Hono<AppBindings>()
  .use("*", authGuard)
  .get("/me", async (c) => {
    const user = c.get("user");
    const profile = await userService.getProfile(user.id);
    c.header("Cache-Control", "no-store");
    return c.json({ user: profile });
  })
  .patch("/profile", zValidator("json", updateProfileSchema), async (c) => {
    const user = c.get("user");
    const data = c.req.valid("json");

    // Belt and braces: the validated payload AND the raw body. Either one
    // carrying a server-only field is a hard rejection, so no code path can
    // smuggle the column through even if the shared validator stops listing it.
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      // The body was already consumed by the validator; the validated payload
      // below is then the only view available.
      raw = undefined;
    }

    const rejected = findServerOnlyProfileFields(data, raw);
    if (rejected.length > 0) {
      return c.json({ error: SERVER_ONLY_FIELD_ERROR, field: rejected[0] }, 400);
    }

    const updated = await userService.updateProfile(user.id, data);
    return c.json({ user: updated });
  })
  .get("/preferences", async (c) => {
    const user = c.get("user");
    const preferences = await userService.getPreferences(user.id);
    c.header("Cache-Control", "no-store");
    return c.json({ preferences });
  })
  .put("/preferences", zValidator("json", userPreferenceSchema), async (c) => {
    const user = c.get("user");
    const data = c.req.valid("json");
    const preferences = await userService.updatePreferences(user.id, data);
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      category: "user",
      action: "user.preferences_updated",
      targetType: "user",
      targetId: user.id,
      summary: `${user.email} updated delivery preferences (Telegram: ${data.channelEnabled ? "on" : "off"}, Email digest: ${data.emailDigest ? "on" : "off"})`,
      metadata: {
        channelEnabled: data.channelEnabled,
        emailDigest: data.emailDigest,
        audioEnabled: data.audioEnabled,
        topics: data.topics,
      },
    });
    return c.json({ preferences });
  })
  // Mint a signed, expiring Telegram deep link. The webhook no longer accepts
  // a bare user id, so this is how a user connects their Telegram account.
  .post("/telegram-link", async (c) => {
    const user = c.get("user");
    const token = await issueTelegramLinkToken(user.id);
    const botUsername = (process.env.TELEGRAM_BOT_USERNAME || "first_cup_tech_bot").replace(
      /^@/,
      "",
    );
    c.header("Cache-Control", "no-store");
    return c.json({
      token,
      botUsername,
      deepLink: buildTelegramDeepLink(botUsername, token),
      expiresInSeconds: 15 * 60,
    });
  });
