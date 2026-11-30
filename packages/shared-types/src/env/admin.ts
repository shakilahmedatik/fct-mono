import { z } from "zod";
import { logLevelSchema } from "./common";

export const adminEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(3002),
  // A path ("/api") when using the same-origin proxy, or an absolute URL.
  NEXT_PUBLIC_API_URL: z.string().default("/api"),
  NEXT_PUBLIC_DEV_ADMIN_EMAIL: z.string().optional(),
  NEXT_PUBLIC_DEV_ADMIN_PASSWORD: z.string().optional(),
  /** The API as reachable from this Next.js server (rewrite destination). */
  API_INTERNAL_URL: z.string().url().default("http://127.0.0.1:4000"),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: logLevelSchema,
});

export type AdminEnv = z.infer<typeof adminEnvSchema>;
