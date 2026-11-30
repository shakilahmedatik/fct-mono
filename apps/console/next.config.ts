import type { NextConfig } from "next";

/**
 * Same-origin API proxy.
 *
 * The browser talks to `/api/*` on THIS app's origin and Next.js forwards the
 * request to the API. Better Auth's session cookie is therefore issued for this
 * app's host, which means the Next.js server (`proxy.ts`, server components)
 * can read it and enforce auth before any protected markup is rendered.
 *
 * - `/api/auth/*` → `${API}/api/auth/*` (Better Auth's base path, unchanged)
 * - `/api/*`      → `${API}/*`          (every other API route)
 *
 * `API_INTERNAL_URL` is the API as reachable from this server (e.g. a Docker
 * service name). It falls back to an absolute `NEXT_PUBLIC_API_URL` for
 * existing environments.
 *
 * NOTE: the API now sees this server as the TCP peer. Set `TRUSTED_PROXY_HOPS`
 * on the API so rate limiting keys on the real client IP from
 * `X-Forwarded-For`.
 */
const legacyPublicUrl = process.env.NEXT_PUBLIC_API_URL;
const API_INTERNAL_URL = (
  process.env.API_INTERNAL_URL ??
  (legacyPublicUrl && /^https?:\/\//i.test(legacyPublicUrl)
    ? legacyPublicUrl
    : "http://127.0.0.1:4000")
).replace(/\/+$/, "");

// Every client in `@repo/api-client` resolves a relative base against the page
// origin in the browser and against `API_INTERNAL_URL` on the server.
process.env.API_INTERNAL_URL = API_INTERNAL_URL;
process.env.NEXT_PUBLIC_API_URL = "/api";

/**
 * Baseline security headers for every response this app serves.
 *
 * The API sets its own headers, but the HTML these apps serve had none —
 * no CSP, no clickjacking protection, no HSTS. Notes on the CSP:
 * - `script-src`/`style-src` allow 'unsafe-inline' because the zero-FOUC
 *   ThemeScript is an inline <script> and Tailwind/Next inject inline
 *   styles; there is no 'unsafe-eval' (production Next.js does not need it).
 * - `connect-src` allows https:/wss: because the web app calls the API at
 *   its configured absolute origin (NEXT_PUBLIC_API_URL), which is not
 *   known statically here; console/admin use the same-origin /api rewrite.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https: wss:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];
const nextConfig: NextConfig = {
  transpilePackages: ["@repo/ui", "@repo/api-client", "@repo/shared-types"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  env: {
    NEXT_PUBLIC_API_URL: "/api",
  },
  async rewrites() {
    return [
      { source: "/api/auth/:path*", destination: `${API_INTERNAL_URL}/api/auth/:path*` },
      { source: "/api/:path*", destination: `${API_INTERNAL_URL}/:path*` },
    ];
  },
};

export default nextConfig;
