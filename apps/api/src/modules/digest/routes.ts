import { zValidator } from "@hono/zod-validator";
import { digestQuerySchema, feedbackSchema } from "@repo/shared-types/validators";
import { Hono } from "hono";
import { authGuard } from "../../middleware/auth-guard";
import type { AppBindings } from "../../types";
import { digestService } from "./service";

export const digestRouter = new Hono<AppBindings>()
  .get("/public/latest", async (c) => {
    const digest = await digestService.getLatestMasterDigest();
    return c.json({ digest });
  })
  .use("*", authGuard)
  .get("/", zValidator("query", digestQuerySchema), async (c) => {
    const user = c.get("user");
    const query = c.req.valid("query");
    // `offset` is bounded so a deep page cannot force the database to scan and
    // sort the whole digest table.
    const offset = Math.min(query.offset, 10_000);
    const digests = await digestService.getUserDigests(user.id, query.limit, offset, {
      status: query.status,
      type: query.type,
    });
    return c.json({ digests });
  })
  .get("/latest", async (c) => {
    const user = c.get("user");
    const latest = await digestService.getLatestDigest(user.id);
    return c.json({ digest: latest });
  })
  .get("/:id", async (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    const digest = await digestService.getDigestById(id, user.id);
    return c.json({ digest });
  })
  // The digest id always comes from the path. The body may repeat it (the shared
  // schema still accepts an optional `digestId`), but the path wins so a caller
  // cannot write feedback against a digest they do not name in the URL.
  .post("/:id/feedback", zValidator("json", feedbackSchema), async (c) => {
    const user = c.get("user");
    const digestId = c.req.param("id");
    const data = c.req.valid("json");
    const feedback = await digestService.submitFeedback(user.id, {
      ...data,
      digestId,
    });
    return c.json({ feedback });
  })
  .post("/trigger", async (c) => {
    const user = c.get("user");
    // The stored plan is the entitlement; it was read by nothing before, so any
    // account on any plan could enqueue a full paid pipeline run.
    const result = await digestService.triggerGeneration(user.id, user.plan);
    return c.json(result);
  });
