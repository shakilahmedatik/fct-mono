import type { NextConfig } from "next";

const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  transpilePackages: ["@repo/ui", "@repo/api-client", "@repo/shared-types"],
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
