import { z } from "zod";
import { logLevelSchema } from "./common";

export const consoleEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(3001),
  // A path ("/api") when using the same-origin proxy, or an absolute URL.
  NEXT_PUBLIC_API_URL: z.string().default("/api"),
  /** The API as reachable from this Next.js server (rewrite destination). */
  API_INTERNAL_URL: z.string().url().default("http://127.0.0.1:4000"),
  NEXT_PUBLIC_WEB_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_BILLING_ENABLED: z.enum(["true", "false"]).default("false"),
  NEXT_PUBLIC_DEV_PRO_USER_EMAIL: z.string().optional(),
  NEXT_PUBLIC_DEV_FREE_USER_EMAIL: z.string().optional(),
  NEXT_PUBLIC_DEV_USER_PASSWORD: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: logLevelSchema,
});

export type ConsoleEnv = z.infer<typeof consoleEnvSchema>;
