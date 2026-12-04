import { db, schema } from "@repo/db";
import { eq } from "drizzle-orm";

const CACHE_TTL_MS = 30_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function hasDatabaseUrl(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && !url.includes("your-"));
}

/**
 * Load a JSON-serialized setting from `system_setting` with a short in-process
 * TTL cache so API and worker share configuration without hitting Postgres on
 * every internal call. Falls back gracefully in unit tests without a database.
 */
export async function loadPersistedSetting<T>(key: string): Promise<T | null> {
  const cached = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  if (!hasDatabaseUrl()) {
    return cached ? cached.value : null;
  }

  try {
    const row = await db.query.systemSettings.findFirst({
      where: eq(schema.systemSettings.key, key),
    });
    if (!row) return null;
    const parsed = JSON.parse(row.value) as T;
    memoryCache.set(key, { value: parsed, expiresAt: Date.now() + CACHE_TTL_MS });
    return parsed;
  } catch {
    return cached ? cached.value : null;
  }
}

/**
 * Persist a JSON-serialized setting into `system_setting` and update the local
 * cache. Always writes to the local cache even if no database is attached.
 */
export async function persistSetting<T>(key: string, value: T): Promise<void> {
  memoryCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });

  if (!hasDatabaseUrl()) {
    return;
  }

  try {
    const serialized = JSON.stringify(value);
    await db
      .insert(schema.systemSettings)
      .values({
        key,
        value: serialized,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.systemSettings.key,
        set: {
          value: serialized,
          updatedAt: new Date(),
        },
      });
  } catch {
    // Keep the in-memory value active if the database is temporarily unavailable.
  }
}

export function clearSettingCache(key?: string): void {
  if (key) memoryCache.delete(key);
  else memoryCache.clear();
}
