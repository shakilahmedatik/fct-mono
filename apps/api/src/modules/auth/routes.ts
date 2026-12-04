import { Hono } from "hono";
import { auth } from "../../auth";
import { authGuard } from "../../middleware/auth-guard";
import { rateLimiter } from "../../middleware/rate-limiter";
import type { AppBindings } from "../../types";

const credentialRateLimiter = rateLimiter(10, 60, { scope: "auth-credentials" });
const recoveryRateLimiter = rateLimiter(5, 3600, { scope: "auth-recovery" });

export const authRouter = new Hono<AppBindings>()
  // The type-safe session endpoint is registered BEFORE the Better Auth
  // catch-all. The catch-all is a terminal handler, so registering it first
  // meant this route was unreachable and always answered 404.
  .get("/session", authGuard, (c) => {
    const user = c.get("user");
    const session = c.get("session");
    return c.json({ user, session });
  })
  .get("/providers", (c) =>
    c.json({
      google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      github: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    }),
  )
  // Strict per-route rate limits on credential & account-recovery endpoints so
  // brute-force login, TOTP guessing, and reset-email flooding cannot ride the
  // global 120 req/min budget.
  .use("/sign-in/*", credentialRateLimiter)
  .use("/sign-up/*", credentialRateLimiter)
  .use("/two-factor/*", credentialRateLimiter)
  .use("/request-password-reset", recoveryRateLimiter)
  .use("/forget-password", recoveryRateLimiter)
  .use("/reset-password", credentialRateLimiter)
  .use("/send-verification-email", recoveryRateLimiter)
  // Mount Better Auth catch-all handler.
  .all("/*", async (c) => {
    let req = c.req.raw;
    if (req.bodyUsed) {
      const buffer = await c.req.arrayBuffer();
      req = new Request(req.url, {
        method: req.method,
        headers: req.headers,
        body: buffer,
        duplex: "half",
      } as RequestInit);
    }
    return auth.handler(req);
  });
