import type { NextConfig } from "next";

const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "");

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
  async redirects() {
    return [
      {
        source: "/signup",
        destination: `${appUrl}/signup`,
        permanent: false,
      },
      {
        source: "/login",
        destination: `${appUrl}/login`,
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
