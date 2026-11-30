import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
const localEnv = resolve(__dirname, "../.env");
const rootEnv = resolve(__dirname, "../../../.env");

// Load local .env first, then fallback to repo root .env for monorepo development
if (existsSync(localEnv)) {
  config({ path: localEnv });
}
if (existsSync(rootEnv)) {
  config({ path: rootEnv });
}
