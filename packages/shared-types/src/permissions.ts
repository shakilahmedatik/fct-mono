import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

/**
 * Single source of truth for authorization.
 *
 * Shared by the API (Better Auth `admin` plugin + `requirePermission`
 * middleware) and the Next.js apps (server guards, nav visibility), so the
 * frontend can never disagree with the backend about what a role may do.
 *
 * `user` / `session` come from Better Auth's admin plugin and gate its built-in
 * `/api/auth/admin/*` endpoints. The rest are FirstCup resources.
 */
export const statement = {
  ...defaultStatements,
  dashboard: ["read"],
  digest: ["read", "curate", "publish"],
  playground: ["use"],
} as const;

export const ac = createAccessControl(statement);

/** A regular subscriber. Has no back-office permissions. */
const user = ac.newRole({
  user: [],
  session: [],
});

/** Read-only back-office access: can look, cannot change accounts or publish. */
const support = ac.newRole({
  user: ["list", "get"],
  session: ["list"],
  dashboard: ["read"],
  digest: ["read"],
});

/** Full back-office access. */
const admin = ac.newRole({
  ...adminAc.statements,
  dashboard: ["read"],
  digest: ["read", "curate", "publish"],
  playground: ["use"],
});

export const roles = { user, support, admin } as const;

export type Role = keyof typeof roles;
export const ROLES = Object.keys(roles) as Role[];

/** Roles allowed into the admin app at all. */
export const BACK_OFFICE_ROLES: readonly Role[] = ["support", "admin"];

type Statement = typeof statement;
export type PermissionRequest = {
  [K in keyof Statement]?: ReadonlyArray<Statement[K][number]>;
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && value in roles;
}

/**
 * Does `role` grant every action in `permissions`?
 *
 * Pure and synchronous (no DB round-trip), so it can run in Hono middleware,
 * Next.js server components and client components alike. Unknown or missing
 * roles are denied.
 */
export function hasPermission(
  role: string | null | undefined,
  permissions: PermissionRequest,
): boolean {
  if (!isRole(role)) return false;
  // biome-ignore lint/suspicious/noExplicitAny: authorize's generic input type is narrower than our mapped request type
  return roles[role].authorize(permissions as any).success;
}

export function isBackOfficeRole(role: string | null | undefined): boolean {
  return isRole(role) && BACK_OFFICE_ROLES.includes(role);
}
