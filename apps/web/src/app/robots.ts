import type { MetadataRoute } from "next";
import { WEB_URL } from "../lib/config";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = WEB_URL.replace(/\/+$/, "");

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
