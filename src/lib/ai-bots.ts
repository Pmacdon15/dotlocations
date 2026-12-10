/**
 * Known AI crawlers, training scrapers, and AI assistant fetchers.
 *
 * Traditional search engines (Googlebot, Bingbot, DuckDuckBot, Applebot, YandexBot)
 * and social link previewers (facebookexternalhit, Twitterbot, Slackbot, Discordbot,
 * LinkedInBot) are intentionally excluded so SEO indexing and social previews are
 * never throttled.
 *
 * Shared between `src/app/robots.ts` (advisory Crawl-delay / Request-Rate) and
 * `src/proxy.ts` (enforced 10 pulls/hour HTTP 429 rate limit).
 */
export const AI_BOT_USER_AGENTS = [
  // OpenAI
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  // Anthropic
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "Claude-Web",
  "anthropic-ai",
  // Perplexity
  "PerplexityBot",
  "Perplexity-User",
  // Google AI (distinct from Googlebot)
  "Google-Extended",
  "GoogleOther-Image",
  "GoogleOther-Video",
  "GoogleOther",
  "CloudVertexBot",
  // Apple AI (distinct from Applebot)
  "Applebot-Extended",
  // Meta AI (distinct from facebookexternalhit)
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "FacebookBot",
  // ByteDance / TikTok
  "Bytespider",
  "TikTokSpider",
  // Common Crawl & AI training datasets / scrapers
  "CCBot",
  "Diffbot",
  "Omgilibot",
  "Omgili",
  "ImagesiftBot",
  "img2dataset",
  // Cohere
  "cohere-training-data-crawler",
  "cohere-ai",
  // Other AI assistants & crawlers
  "Amazonbot",
  "YouBot",
  "Ai2Bot-Dolma",
  "AI2Bot",
  "Timpibot",
  "PetalBot",
  "Kangaroo Bot",
  "PanguBot",
  "DuckAssistBot",
  "MistralAI-User",
  "DeepSeekBot",
  "xAI-Bot",
  "GrokBot",
  "FirecrawlAgent",
  "Manus-User",
  "Devin",
] as const;

export const AI_BOT_HOURLY_LIMIT = 10;
export const AI_BOT_WINDOW_SECONDS = 3600;
/** 3600 seconds / 10 pulls = 360 seconds between requests. */
export const AI_BOT_CRAWL_DELAY_SECONDS = AI_BOT_WINDOW_SECONDS / AI_BOT_HOURLY_LIMIT;

type BotMatcher = {
  key: string;
  pattern: RegExp;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Sort longest-first so more specific tokens (e.g. "Omgilibot", "Ai2Bot-Dolma",
// "GoogleOther-Image") match before shorter prefixes ("Omgili", "AI2Bot", "GoogleOther").
const MATCHERS: readonly BotMatcher[] = [...AI_BOT_USER_AGENTS]
  .sort((a, b) => b.length - a.length)
  .map((token) => ({
    key: token.toLowerCase().replace(/\s+/g, "-"),
    // Token boundary check so tokens don't match inside unrelated words.
    pattern: new RegExp(`(?<![a-z0-9-])${escapeRegExp(token)}(?![a-z0-9-])`, "i"),
  }));

/**
 * Returns the normalized bot key if `userAgent` belongs to a known AI crawler/fetcher,
 * or `null` for regular browsers, traditional search engines, and social preview bots.
 */
export function matchAiBot(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  for (const matcher of MATCHERS) {
    if (matcher.pattern.test(userAgent)) return matcher.key;
  }
  return null;
}
