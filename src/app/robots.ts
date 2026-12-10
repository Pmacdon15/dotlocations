import type { MetadataRoute } from "next";
import {
  AI_BOT_CRAWL_DELAY_SECONDS,
  AI_BOT_HOURLY_LIMIT,
  AI_BOT_USER_AGENTS,
} from "@/lib/ai-bots";
import { SITE_URL } from "@/lib/site";

/**
 * Wide-open robots.txt: every route is allowed for all crawlers.
 * AI crawlers are explicitly allowed as well, with a 10 pulls/hour rate limit
 * advertised via Crawl-delay (360 s) and Request-Rate (10/1h) and enforced in
 * `src/proxy.ts` with HTTP 429 responses.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
      },
      {
        userAgent: [...AI_BOT_USER_AGENTS],
        allow: "/",
        crawlDelay: AI_BOT_CRAWL_DELAY_SECONDS,
        other: {
          "Request-Rate": `${AI_BOT_HOURLY_LIMIT}/1h`,
        },
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
