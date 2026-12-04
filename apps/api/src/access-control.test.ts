import { describe, expect, it } from "bun:test";
import {
  hasPermission,
  isBackOfficeRole,
  type PermissionRequest,
  ROLES,
} from "@repo/shared-types/permissions";
import { Hono } from "hono";
import { app } from "./app";
import { requireBackOffice, requirePermission } from "./middleware/role-guard";

/**
 * Access-control matrix.
 *
 * 1. Every registered route is either on the explicit PUBLIC allowlist or
 *    refuses an anonymous request with 401. Adding a route without a guard
 *    fails this suite until someone consciously makes it public.
 * 2. The role → permission matrix is pinned, so widening a role is a visible,
 *    reviewed diff.
 * 3. The middleware returns 403 (not 401, not 200) for a signed-in user who
 *    lacks the permission.
 */

const PUBLIC_ROUTES = new Set([
  "GET /health",
  "GET /ready",
  "GET /api/auth/providers",
  "GET /digests/public/latest",
  "GET /blog/posts",
  "GET /blog/:slug",
  "POST /newsletter/subscribe",
  "POST /newsletter/unsubscribe",
  "POST /contact",
  // Webhooks authenticate by signature, not session (covered in app.test.ts).
  "POST /billing/webhook",
  "POST /delivery/telegram/webhook",
]);

function registeredRoutes(): Array<{ method: string; path: string }> {
  const seen = new Set<string>();
  const out: Array<{ method: string; path: string }> = [];
  for (const r of app.routes) {
    if (r.method === "ALL") continue; // middleware and the Better Auth catch-all
    const key = `${r.method} ${r.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ method: r.method, path: r.path });
  }
  return out;
}

describe("Every non-public route requires a session", () => {
  const routes = registeredRoutes().filter((r) => !PUBLIC_ROUTES.has(`${r.method} ${r.path}`));

  it("discovers the protected routes", () => {
    expect(routes.length).toBeGreaterThan(40);
  });

  for (const { method, path } of routes) {
    it(`${method} ${path} → 401 when anonymous`, async () => {
      const url = path.replace(/:[A-Za-z]+/g, "x");
      const res = await app.request(url, {
        method,
        headers: { "content-type": "application/json" },
        body: method === "GET" || method === "DELETE" ? undefined : "{}",
      });
      expect(res.status).toBe(401);
    });
  }
});

describe("Role → permission matrix", () => {
  const cases: Array<[PermissionRequest, Record<string, boolean>]> = [
    [{ dashboard: ["read"] }, { user: false, support: true, admin: true }],
    [{ user: ["list"] }, { user: false, support: true, admin: true }],
    [{ user: ["ban"] }, { user: false, support: false, admin: true }],
    [{ user: ["set-role"] }, { user: false, support: false, admin: true }],
    [{ digest: ["read"] }, { user: false, support: true, admin: true }],
    [{ digest: ["publish"] }, { user: false, support: false, admin: true }],
    [{ playground: ["use"] }, { user: false, support: false, admin: true }],
  ];

  for (const [permissions, expected] of cases) {
    for (const role of ROLES) {
      it(`${role} ${expected[role] ? "may" : "may not"} ${JSON.stringify(permissions)}`, () => {
        expect(hasPermission(role, permissions)).toBe(expected[role]);
      });
    }
  }

  it("denies unknown and missing roles", () => {
    expect(hasPermission("superuser", { dashboard: ["read"] })).toBe(false);
    expect(hasPermission(null, { dashboard: ["read"] })).toBe(false);
    expect(hasPermission(undefined, { dashboard: ["read"] })).toBe(false);
  });

  it("treats only support and admin as back-office", () => {
    expect(isBackOfficeRole("user")).toBe(false);
    expect(isBackOfficeRole("support")).toBe(true);
    expect(isBackOfficeRole("admin")).toBe(true);
    expect(isBackOfficeRole(null)).toBe(false);
  });
});

describe("Permission middleware", () => {
  function harness(role: string | null) {
    // biome-ignore lint/suspicious/noExplicitAny: test harness injects a minimal user
    const h = new Hono<any>();
    h.use("*", async (c, next) => {
      if (role !== null) c.set("user", { id: "u1", role });
      await next();
    });
    h.get("/ban", requirePermission({ user: ["ban"] }), (c) => c.text("ok"));
    h.get("/office", requireBackOffice, (c) => c.text("ok"));
    return h;
  }

  it("401 without a user", async () => {
    expect((await harness(null).request("/ban")).status).toBe(401);
    expect((await harness(null).request("/office")).status).toBe(401);
  });

  it("403 for a user lacking the permission", async () => {
    expect((await harness("user").request("/ban")).status).toBe(403);
    expect((await harness("support").request("/ban")).status).toBe(403);
    expect((await harness("user").request("/office")).status).toBe(403);
  });

  it("200 for a role holding the permission", async () => {
    expect((await harness("admin").request("/ban")).status).toBe(200);
    expect((await harness("support").request("/office")).status).toBe(200);
  });
});

describe("Auth credential and recovery endpoints are rate limited", () => {
  it("throttles /api/auth/request-password-reset after 5 requests per hour", async () => {
    let limited: Response | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = await app.request("/api/auth/request-password-reset", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({}),
      });
      if (res.status === 429) {
        limited = res;
        break;
      }
    }
    expect(limited).not.toBeNull();
    expect(limited?.headers.get("retry-after")).toBeTruthy();
  });

  it("throttles /api/auth/sign-in/email after 10 requests per minute", async () => {
    let limited: Response | null = null;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const res = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.88",
        },
        body: JSON.stringify({}),
      });
      if (res.status === 429) {
        limited = res;
        break;
      }
    }
    expect(limited).not.toBeNull();
    expect(limited?.headers.get("retry-after")).toBeTruthy();
  });
});
