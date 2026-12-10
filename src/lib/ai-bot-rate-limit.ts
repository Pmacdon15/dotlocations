import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { AI_BOT_HOURLY_LIMIT, AI_BOT_WINDOW_SECONDS } from "@/lib/ai-bots";

export type AiRateLimitResult = {
  botKey: string;
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Unix timestamp in seconds when the current 1-hour window resets. */
  resetAtSeconds: number;
  /** Whole seconds until the current 1-hour window resets (minimum 1). */
  retryAfterSeconds: number;
};

export type AiRateLimitStore = {
  increment(
    botKey: string,
    windowStartMs: number,
    waitUntil?: (promise: Promise<unknown>) => void,
  ): Promise<number>;
};

const WINDOW_MS = AI_BOT_WINDOW_SECONDS * 1000;

/**
 * In-memory fixed-window store used in unit tests, local dev without DATABASE_URL,
 * and as a resilient fallback if Postgres is temporarily unreachable.
 */
export function createMemoryAiRateLimitStore(): AiRateLimitStore {
  const counts = new Map<string, { hits: number; windowStartMs: number }>();

  return {
    async increment(botKey: string, windowStartMs: number): Promise<number> {
      // Opportunistically evict expired buckets so memory stays bounded.
      if (counts.size > 200) {
        for (const [k, entry] of counts) {
          if (entry.windowStartMs < windowStartMs) counts.delete(k);
        }
      }
      const key = `${botKey}:${windowStartMs}`;
      const existing = counts.get(key);
      const hits = existing ? existing.hits + 1 : 1;
      counts.set(key, { hits, windowStartMs });
      return hits;
    },
  };
}

const memoryFallbackStore = createMemoryAiRateLimitStore();

let neonClient: NeonQueryFunction<false, false> | undefined;

function getNeonClient(): NeonQueryFunction<false, false> | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!neonClient) neonClient = neon(url);
  return neonClient;
}

const postgresStore: AiRateLimitStore = {
  async increment(botKey: string, windowStartMs: number, waitUntil): Promise<number> {
    const db = getNeonClient();
    if (!db) return memoryFallbackStore.increment(botKey, windowStartMs);

    const windowStartIso = new Date(windowStartMs).toISOString();
    const rows = (await db`
      insert into ai_bot_rate_limits (bot_key, window_start, hits)
      values (${botKey}, ${windowStartIso}::timestamptz, 1)
      on conflict (bot_key, window_start)
      do update set hits = ai_bot_rate_limits.hits + 1
      returning hits
    `) as Array<{ hits: number }>;

    const hits = Number(rows[0]?.hits ?? 1);

    // On the first hit of a new hour window, prune expired buckets older than 2 hours.
    if (hits === 1) {
      const cutoffIso = new Date(windowStartMs - 2 * WINDOW_MS).toISOString();
      const prune = db`delete from ai_bot_rate_limits where window_start < ${cutoffIso}::timestamptz`.catch(
        () => {},
      );
      if (waitUntil) waitUntil(prune);
    }

    return hits;
  },
};

export async function checkAiBotRateLimit(
  botKey: string,
  options?: {
    nowMs?: number;
    limit?: number;
    store?: AiRateLimitStore;
    waitUntil?: (promise: Promise<unknown>) => void;
  },
): Promise<AiRateLimitResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const limit = options?.limit ?? AI_BOT_HOURLY_LIMIT;
  const store = options?.store ?? postgresStore;

  const windowStartMs = Math.floor(nowMs / WINDOW_MS) * WINDOW_MS;
  const resetAtMs = windowStartMs + WINDOW_MS;
  const resetAtSeconds = Math.floor(resetAtMs / 1000);
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

  let hits: number;
  try {
    hits = await store.increment(botKey, windowStartMs, options?.waitUntil);
  } catch (error) {
    console.warn("[ai-rate-limit] primary store failed, falling back to memory", error);
    hits = await memoryFallbackStore.increment(botKey, windowStartMs);
  }

  const allowed = hits <= limit;
  const remaining = Math.max(0, limit - hits);

  return {
    botKey,
    allowed,
    limit,
    remaining,
    resetAtSeconds,
    retryAfterSeconds,
  };
}

export function applyAiRateLimitHeaders(headers: Headers, result: AiRateLimitResult): void {
  headers.set("X-RateLimit-Limit", String(result.limit));
  headers.set("X-RateLimit-Remaining", String(result.remaining));
  headers.set("X-RateLimit-Reset", String(result.resetAtSeconds));
  headers.set("RateLimit-Policy", `${result.limit};w=${AI_BOT_WINDOW_SECONDS}`);
}

export function aiRateLimitedResponse(result: AiRateLimitResult): Response {
  const headers = new Headers({
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": String(result.retryAfterSeconds),
  });
  applyAiRateLimitHeaders(headers, result);

  return new Response(
    `AI crawler rate limit exceeded (${result.limit} requests per hour). Please retry after ${result.retryAfterSeconds} seconds.\n`,
    { status: 429, headers },
  );
}
