import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { REGIONS, regionPath } from "@/lib/regions";
import { SCALES_VERIFIED_ON } from "@/lib/scales";
import { SITE_URL } from "@/lib/site";

const LEGAL_LAST_UPDATED = "2026-12-09";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("hours");

  const now = new Date();

  return [
    {
      url: SITE_URL,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 1,
      images: [`${SITE_URL}/opengraph-image`],
    },
    {
      url: `${SITE_URL}/scales`,
      lastModified: SCALES_VERIFIED_ON,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/history`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    ...REGIONS.map((region) => ({
      url: `${SITE_URL}${regionPath(region.slug)}`,
      lastModified: now,
      changeFrequency: "hourly" as const,
      priority: 0.85,
    })),
    {
      url: `${SITE_URL}/faq`,
      lastModified: LEGAL_LAST_UPDATED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${SITE_URL}/terms`,
      lastModified: LEGAL_LAST_UPDATED,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${SITE_URL}/privacy`,
      lastModified: LEGAL_LAST_UPDATED,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
