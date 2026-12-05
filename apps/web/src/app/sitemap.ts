import { createApiClient } from "@repo/api-client";
import { isBillingEnabled } from "@repo/shared-types/entitlements";
import type { MetadataRoute } from "next";
import { WEB_URL } from "../lib/config";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = WEB_URL.replace(/\/+$/, "");
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1.0,
    },
    ...(isBillingEnabled()
      ? [
          {
            url: `${baseUrl}/pricing`,
            lastModified: now,
            changeFrequency: "weekly" as const,
            priority: 0.8,
          },
        ]
      : []),
    {
      url: `${baseUrl}/blog`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  try {
    const client = createApiClient();
    const res = await client.blog.posts.$get({ query: { limit: 50 } });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.posts)) {
        for (const post of data.posts) {
          entries.push({
            url: `${baseUrl}/blog/${post.slug}`,
            lastModified: post.publishedAt ? new Date(post.publishedAt) : now,
            changeFrequency: "weekly",
            priority: 0.7,
          });
        }
      }
    }
  } catch {
    // Keep static core routes if API is unreachable during build/crawl.
  }

  return entries;
}
