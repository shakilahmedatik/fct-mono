import { closeDb } from "@repo/db";
import { parseEnv } from "@repo/shared-types/env";
import { app } from "./app";
import { closeQueues } from "./lib/queue-client";
import { closeRedis } from "./lib/redis";
import { logger } from "./middleware/logger";

/**
 * Validate the environment before anything else runs.
 *
 * `DATABASE_URL`, `BETTER_AUTH_SECRET` and friends were only ever read deep
 * inside request handling, so a misconfigured deployment booted "successfully"
 * and then failed on its first request — or, worse, booted and served traffic
 * with an unusable auth secret. Validating here fails fast, at boot, with a
 * message that names the offending variable.
 *
 * The thrown error is caught only to log it in full and exit non-zero: a bad
 * environment must stop the process, never fall through to serving traffic.
 */
try {
  parseEnv("api");
} catch (error) {
  // `console.error` rather than `logger`: the pino logger reads configuration
  // that may itself be the thing that failed validation.
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

/**
 * `.env.example` and `turbo.json` declare `API_PORT`, while
 * `docker-compose.prod.yml` and `Bun.serve`'s convention use `PORT`. Accept
 * either so the documented and the deployed variable both work; the documented
 * name wins when both are set.
 */
const port = Number(process.env.API_PORT || process.env.PORT) || 4000;

logger.info(`🚀 First Cup Tech API server listening on http://localhost:${port}`);

export default {
  port,
  fetch: app.fetch,
  // Bun defaults idleTimeout to 10-15s if omitted. AI synthesis and audio
  // generation steps take 30-90s, so allow up to Bun's maximum (255s) and let
  // the requestTimeout middleware enforce route-specific timeouts.
  idleTimeout: 255,
};

export type { AppType } from "./app";

/**
 * Graceful shutdown.
 *
 * Without this, a deploy kills in-flight requests, leaks the Redis and
 * Postgres pools, and leaves BullMQ bookkeeping mid-flight — BullMQ relies on
 * a clean close to move active jobs back to `wait`.
 */
let shuttingDown = false;

async function handleShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info({ signal }, "Gracefully shutting down the API...");

  await Promise.allSettled([closeQueues(), closeRedis(), closeDb()]);

  logger.info("API shut down cleanly.");
  process.exit(0);
}

process.on("SIGINT", () => handleShutdown("SIGINT"));
process.on("SIGTERM", () => handleShutdown("SIGTERM"));
