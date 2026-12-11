import { type NextFetchEvent, type NextRequest, NextResponse } from "next/server";
import {
  type AiRateLimitResult,
  aiRateLimitedResponse,
  applyAiRateLimitHeaders,
  checkAiBotRateLimit,
} from "@/lib/ai-bot-rate-limit";
import { matchAiBot } from "@/lib/ai-bots";

export default async function proxy(request: NextRequest, event: NextFetchEvent) {
  let aiRateLimit: AiRateLimitResult | null = null;

  // Always let every crawler read /robots.txt without consuming rate-limit quota.
  if (request.nextUrl.pathname !== "/robots.txt") {
    const botKey = matchAiBot(request.headers.get("user-agent"));
    if (botKey) {
      aiRateLimit = await checkAiBotRateLimit(botKey, {
        waitUntil: (promise) => event.waitUntil(promise),
      });
      if (!aiRateLimit.allowed) {
        return aiRateLimitedResponse(aiRateLimit);
      }
    }
  }

  const finalResponse = NextResponse.next();

  if (aiRateLimit) {
    applyAiRateLimitHeaders(finalResponse.headers, aiRateLimit);
  }

  return finalResponse;
}

export const config = {
  matcher: [
    // Skip Next internals, static files and Workflow's internal routes.
    // Intentionally include /sitemap.xml so AI crawler rate limits apply to it too.
    "/((?!_next|\\.well-known/workflow/|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
