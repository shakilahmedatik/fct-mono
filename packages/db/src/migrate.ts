import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import pino from "pino";
import postgres from "postgres";
import { seed } from "./seed";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Resolve the repo-root .env relative to THIS FILE, not the current working
// directory: `config({ path: "../../.env" })` is resolved against process.cwd(),
// so running this script from the repo root silently loaded the wrong file.
config({ path: resolve(__dirname, "../../../.env") });

const logger = pino({ level: process.env.LOG_LEVEL || "info" });

async function connectWithRetry(connectionString: string, maxAttempts = 10, delayMs = 1500) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const sql = postgres(connectionString, { max: 1, connect_timeout: 5 });
      await sql`SELECT 1`;
      return sql;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      logger.warn(
        `Database connection attempt ${attempt}/${maxAttempts} failed, retrying in ${delayMs}ms...`,
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error("Unable to connect to database");
}

export async function runMigrations() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    logger.error(
      "DATABASE_URL is not set. Point it at the database you want to migrate " +
        '(e.g. "postgresql://postgres:postgres@localhost:5432/first_cup_tech") and ' +
        "re-run. The migrate script no longer falls back to a default database.",
    );
    process.exit(1);
  }

  logger.info("Connecting to database for migrations...");
  const sql = await connectWithRetry(connectionString);
  const db = drizzle(sql);

  logger.info("Applying migrations from drizzle/migrations...");
  await migrate(db, {
    migrationsFolder: resolve(__dirname, "../drizzle/migrations"),
  });

  logger.info("Migrations applied successfully!");

  // Safe auto-seed: only seed if explicitly requested or if SEED_IF_EMPTY is enabled on an empty DB
  const shouldSeedIfEmpty =
    process.env.SEED_IF_EMPTY === "true" || process.env.AUTO_SEED === "true";
  const forceSeed = process.env.FORCE_SEED === "true";

  if (forceSeed || shouldSeedIfEmpty) {
    let count = 0;
    try {
      const [{ count: userCount }] = await sql`SELECT count(*)::int AS count FROM "user"`;
      count = userCount;
    } catch (e) {
      logger.warn({ err: e }, "Could not query user count to determine seed status");
      count = -1;
    }

    if (forceSeed || count === 0) {
      logger.info(
        forceSeed
          ? "FORCE_SEED=true: running database seed..."
          : "Database is empty: auto-seeding initial users and dev data...",
      );
      await sql.end();
      await seed({ connectionString });
      return;
    }

    if (count > 0) {
      logger.info(
        `Database already contains data (${count} users). Skipping automatic seed to preserve existing records.`,
      );
    }
  }

  await sql.end();
}

if (import.meta.main) {
  runMigrations().catch((err) => {
    logger.error({ err }, "Migration failed:");
    process.exit(1);
  });
}
