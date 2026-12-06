import { db, schema } from "./index";

export type AuditCategory = "admin" | "user" | "pipeline" | "delivery" | "newsletter";

export interface RecordAuditLogInput {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  category: AuditCategory;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
}

/**
 * Append an entry to the central platform `audit_log` table.
 *
 * Audit persistence is best-effort: a transient logging failure must never
 * break the user-facing or pipeline operation that emitted it.
 */
export async function recordAuditLog(input: RecordAuditLogInput): Promise<void> {
  try {
    await db.insert(schema.auditLogs).values({
      id: crypto.randomUUID(),
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      actorRole: input.actorRole ?? null,
      category: input.category,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      summary: input.summary,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      createdAt: new Date(),
    });
  } catch (error) {
    console.error(
      "Failed to persist audit log entry:",
      error instanceof Error ? error.message : String(error),
    );
  }
}
