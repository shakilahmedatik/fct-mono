import {
  hasPermission,
  isBackOfficeRole,
  type PermissionRequest,
  type Role,
} from "@repo/shared-types/permissions";
import { createMiddleware } from "hono/factory";
import type { AppBindings } from "../types";

/**
 * Authorization middleware. Must run after `authGuard`.
 *
 * Permissions are resolved from the shared access-control matrix in
 * `@repo/shared-types/permissions` — the same matrix Better Auth's admin
 * plugin and the Next.js apps use — so a role can never mean one thing to the
 * API and another to the UI.
 */

/** Require every action in `permissions` (e.g. `{ digest: ["publish"] }`). */
export function requirePermission(permissions: PermissionRequest) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const user = c.get("user") as { role?: string | null } | undefined;
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (!hasPermission(user.role, permissions)) {
      return c.json({ error: "Forbidden: insufficient permissions" }, 403);
    }
    await next();
  });
}

/** Require any back-office role (`support` or `admin`). */
export const requireBackOffice = createMiddleware<AppBindings>(async (c, next) => {
  const user = c.get("user") as { role?: string | null } | undefined;
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  if (!isBackOfficeRole(user.role)) {
    return c.json({ error: "Forbidden: insufficient permissions" }, 403);
  }
  await next();
});

/**
 * Require an exact role. Prefer `requirePermission` — this exists for the rare
 * case where identity, not capability, is the rule.
 */
export function roleGuard(requiredRole: Role) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const user = c.get("user") as { role?: string | null } | undefined;
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (user.role !== requiredRole) {
      return c.json({ error: "Forbidden: insufficient permissions" }, 403);
    }
    await next();
  });
}
