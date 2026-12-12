import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import {
  aiRateLimitedResponse,
  applyAiRateLimitHeaders,
  checkAiBotRateLimit,
  createMemoryAiRateLimitStore,
} from "@/lib/ai-bot-rate-limit";
import { AI_BOT_CRAWL_DELAY_SECONDS, AI_BOT_HOURLY_LIMIT, AI_BOT_USER_AGENTS, matchAiBot } from "@/lib/ai-bots";
import { buildRegionMetadata, nearbyScalesForRegion, REGIONS } from "@/lib/regions";
import { SCALES } from "@/lib/scales";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildHomeJsonLd,
  buildScalesJsonLd,
  buildSiteJsonLd,
  serializeJsonLd,
} from "@/lib/seo-jsonld";
import { SITE_FAQS, SITE_KEYWORDS, SITE_TITLE, SITE_URL } from "@/lib/site";

describe("AI bot detection", () => {
  it.each([
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
      "gptbot",
    ],
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
      "oai-searchbot",
    ],
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
      "chatgpt-user",
    ],
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
      "claudebot",
    ],
    ["Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)", "perplexitybot"],
    ["Mozilla/5.0 (compatible; Google-Extended)", "google-extended"],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot-Extended/0.1)",
      "applebot-extended",
    ],
    [
      "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
      "bytespider",
    ],
    ["CCBot/2.0 (https://commoncrawl.org/faq/)", "ccbot"],
    ["meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)", "meta-externalagent"],
    ["Mozilla/5.0 (compatible; DeepSeekBot/1.0)", "deepseekbot"],
    ["Mozilla/5.0 (compatible; GrokBot/1.0)", "grokbot"],
    ["Mozilla/5.0 (compatible; Ai2Bot-Dolma/1.0)", "ai2bot-dolma"],
  ])("detects AI bot %s -> %s", (ua, expected) => {
    expect(matchAiBot(ua)).toBe(expected);
  });

  it.each([
    // Regular browsers
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    // Traditional search engines (must never be throttled)
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)",
    "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
    // Social preview fetchers (must never be throttled)
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Twitterbot/1.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    // Empty / missing
    "",
    null,
    undefined,
  ])("does not match non-AI user agent %s", (ua) => {
    expect(matchAiBot(ua)).toBeNull();
  });
});

describe("AI bot rate limiter (10 pulls/hour)", () => {
  const HOUR_START = Date.parse("2026-12-09T18:00:00Z");

  it("allows 10 pulls per hour and blocks the 11th with HTTP 429", async () => {
    const store = createMemoryAiRateLimitStore();

    for (let i = 1; i <= AI_BOT_HOURLY_LIMIT; i++) {
      const result = await checkAiBotRateLimit("gptbot", {
        nowMs: HOUR_START + i * 1000,
        store,
      });
      expect(result.allowed).toBe(true);
      expect(result.limit).toBe(10);
      expect(result.remaining).toBe(10 - i);
    }

    const blocked = await checkAiBotRateLimit("gptbot", {
      nowMs: HOUR_START + 60_000,
      store,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(3540);

    const res = aiRateLimitedResponse(blocked);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("3540");
    expect(res.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res.headers.get("RateLimit-Policy")).toBe("10;w=3600");
    expect(await res.text()).toContain("10 requests per hour");
  });

  it("resets cleanly on the next 1-hour window and isolates different bots", async () => {
    const store = createMemoryAiRateLimitStore();

    for (let i = 0; i < 10; i++) {
      await checkAiBotRateLimit("gptbot", { nowMs: HOUR_START + 1000, store });
    }
    expect((await checkAiBotRateLimit("gptbot", { nowMs: HOUR_START + 2000, store })).allowed).toBe(false);

    // Different AI bot still has its own fresh quota.
    const claude = await checkAiBotRateLimit("claudebot", { nowMs: HOUR_START + 2000, store });
    expect(claude.allowed).toBe(true);
    expect(claude.remaining).toBe(9);

    // Next hour resets gptbot.
    const nextHour = await checkAiBotRateLimit("gptbot", {
      nowMs: HOUR_START + 3600 * 1000,
      store,
    });
    expect(nextHour.allowed).toBe(true);
    expect(nextHour.remaining).toBe(9);
  });

  it("falls back to memory if the primary store throws", async () => {
    const brokenStore = {
      async increment() {
        throw new Error("db unreachable");
      },
    };
    const result = await checkAiBotRateLimit("perplexitybot-fallback-test", {
      nowMs: HOUR_START,
      store: brokenStore,
    });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(9);

    const headers = new Headers();
    applyAiRateLimitHeaders(headers, result);
    expect(headers.get("X-RateLimit-Limit")).toBe("10");
    expect(headers.get("X-RateLimit-Remaining")).toBe("9");
  });
});

describe("robots.txt, manifest, and JSON-LD SEO", () => {
  it("keeps robots.txt wide open while advertising 10 pulls/hour for AI crawlers", () => {
    const config = robots();
    expect(config.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    expect(config.host).toBe(SITE_URL);
    expect(Array.isArray(config.rules)).toBe(true);

    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const wildcardRule = rules.find((r) => r.userAgent === "*");
    expect(wildcardRule).toBeDefined();
    expect(wildcardRule?.allow).toBe("/");
    expect(wildcardRule?.disallow).toBeUndefined();

    const aiRule = rules.find((r) => Array.isArray(r.userAgent));
    expect(aiRule).toBeDefined();
    expect(aiRule?.allow).toBe("/");
    expect(aiRule?.disallow).toBeUndefined();
    expect(aiRule?.crawlDelay).toBe(AI_BOT_CRAWL_DELAY_SECONDS);
    expect(aiRule?.other).toEqual({ "Request-Rate": "10/1h" });
    expect(aiRule?.userAgent).toEqual([...AI_BOT_USER_AGENTS]);
  });

  it("generates a valid web manifest", () => {
    const m = manifest();
    expect(m.short_name).toBe("AB DOT Watch");
    expect(m.start_url).toBe("/");
    expect(m.lang).toBe("en-CA");
  });

  it("builds valid Schema.org JSON-LD graphs and safely escapes <", () => {
    const site = buildSiteJsonLd();
    const home = buildHomeJsonLd();
    const faq = buildFaqJsonLd();
    const crumbs = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "FAQ", path: "/faq" },
    ]);

    expect(JSON.stringify(site)).toContain(SITE_URL);
    expect(JSON.stringify(home)).toContain("Dataset");
    expect(JSON.stringify(home)).not.toContain("kml");
    expect(JSON.stringify(home)).not.toContain("FAQPage");
    expect(JSON.stringify(faq)).toContain("FAQPage");
    expect(JSON.stringify(faq)).toContain(`${SITE_URL}/faq`);
    expect(JSON.stringify(faq)).toContain(SITE_FAQS[0].question);
    expect(JSON.stringify(crumbs)).toContain(`${SITE_URL}/faq`);

    // Google's Dataset rich result flags creator and license when missing.
    const dataset = (home["@graph"] as Array<Record<string, unknown>>).find((n) => n["@type"] === "Dataset");
    expect(dataset?.creator).toMatchObject({ "@type": "Organization", name: expect.any(String), url: SITE_URL });
    expect(dataset?.license).toBe(`${SITE_URL}/terms`);
    const org = (site["@graph"] as Array<Record<string, unknown>>).find((n) => n["@type"] === "Organization");
    expect(org).toMatchObject({ "@id": `${SITE_URL}/#organization`, url: SITE_URL });

    const serialized = serializeJsonLd({ dangerous: "</script><script>alert(1)</script>" });
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script>");
  });

  it("leads the homepage title with Alberta DOT Locations and includes keywords in JSON-LD", () => {
    expect(SITE_TITLE.startsWith("Alberta DOT Locations")).toBe(true);
    expect(SITE_KEYWORDS).toContain("Alberta DOT locations");

    const home = buildHomeJsonLd();
    const dataset = (home["@graph"] as Array<Record<string, unknown>>).find((n) => n["@type"] === "Dataset");
    expect(dataset?.keywords).toEqual(SITE_KEYWORDS);

    const scalesLd = buildScalesJsonLd();
    expect(scalesLd["@type"]).toBe("ItemList");
    expect(scalesLd.numberOfItems).toBe(SCALES.length);
    expect(JSON.stringify(scalesLd)).toContain("Airdrie VIS");
    expect(JSON.stringify(scalesLd)).toContain("GeoCoordinates");
  });

  it("defines regional landing pages with unique slugs, metadata, and nearby weigh scales", () => {
    const slugs = new Set(REGIONS.map((r) => r.slug));
    expect(slugs.size).toBe(REGIONS.length);
    for (const region of REGIONS) {
      const meta = buildRegionMetadata(region.slug);
      expect(meta.alternates?.canonical).toBe(`/locations/${region.slug}`);
      expect(nearbyScalesForRegion(region).length).toBeGreaterThan(0);
    }
  });
});
