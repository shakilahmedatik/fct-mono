import "./load-env";
import { closeDb } from "@repo/db";
import { workerLogger } from "./lib/logger";
import { runAutonomousPipeline } from "./pipeline/orchestrator";

/**
 * Queue-free daily edition entrypoint (intended for GitHub Actions `0 0 * * *`
 * cron or one-off CLI runs). Uses Postgres + DeepSeek + TTS + S3/R2 + Resend +
 * Telegram directly without requiring a persistent Redis/BullMQ worker.
 */
async function main() {
  workerLogger.info("Starting direct daily edition pipeline run (no Redis queue)...");
  const report = await runAutonomousPipeline({
    triggerSource: "cron",
    mode: "direct",
  });

  console.log("\n================ DAILY EDITION REPORT ================");
  console.log(JSON.stringify(report, null, 2));
  console.log("======================================================\n");

  await closeDb();
  process.exit(report.success ? 0 : 1);
}

main().catch(async (err) => {
  console.error("Daily pipeline run error:", err);
  await closeDb().catch(() => {});
  process.exit(1);
});
