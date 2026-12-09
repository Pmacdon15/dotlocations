import { unstable_rethrow } from "next/navigation";

export type Fallible<T> = { data: T; failed: boolean };

/**
 * Runs a query and, if it throws, logs the error and returns `fallback` instead,
 * so one broken query (a schema drift, a Neon outage) degrades a page rather
 * than crashing it. Next.js's own control-flow errors (redirect, notFound,
 * prerender bail-outs) are re-thrown untouched.
 */
export async function withFallback<T>(label: string, fallback: T, run: () => Promise<T>): Promise<Fallible<T>> {
  try {
    return { data: await run(), failed: false };
  } catch (error) {
    unstable_rethrow(error);
    console.error(`[db] ${label} failed`, error);
    return { data: fallback, failed: true };
  }
}
