import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { matchAiBot } from "@/lib/ai-bots";
import {
  aiRateLimitedResponse,
  applyAiRateLimitHeaders,
  checkAiBotRateLimit,
  type AiRateLimitResult,
} from "@/lib/ai-bot-rate-limit";

const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const clerk = authEnabled ? clerkMiddleware() : null;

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

  const response = clerk ? await clerk(request, event) : NextResponse.next();
  const finalResponse = response ?? NextResponse.next();

  if (aiRateLimit) {
    try {
      applyAiRateLimitHeaders(finalResponse.headers, aiRateLimit);
    } catch {
      // If a downstream response has immutable headers, clone it with our rate-limit headers.
      const headers = new Headers(finalResponse.headers);
      applyAiRateLimitHeaders(headers, aiRateLimit);
      return new Response(finalResponse.body, {
        status: finalResponse.status,
        statusText: finalResponse.statusText,
        headers,
      });
    }
  }

  return finalResponse;
}

export const config = {
  matcher: [
    // Skip Next internals, static files and Workflow's internal routes.
    // Intentionally include /sightings.kml and /sitemap.xml so AI crawler rate limits apply to them too.
    "/((?!_next|\\.well-known/workflow/|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
