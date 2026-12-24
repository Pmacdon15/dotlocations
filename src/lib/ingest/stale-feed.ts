import "server-only";
import * as Sentry from "@sentry/nextjs";

/** Marks these events, so the Sentry poll doesn't start Claude on them (src/lib/ci/sentry-poll.ts). */
export const STALE_FEED_TAG = "stale_feed";

/**
 * Tells Sentry that ScrapeCreators keeps sending an old copy of a source. Each
 * source is one Sentry issue, however many polls it affects. Never throws: a
 * reporting problem must not stop the poll.
 */
export async function reportStaleFeed(sourceId: string, newest: string | null, newestKnown: string): Promise<void> {
  try {
    Sentry.captureMessage(`ScrapeCreators is returning an old copy of ${sourceId}`, {
      level: "error",
      fingerprint: ["stale-feed", sourceId],
      tags: { [STALE_FEED_TAG]: "true", source_id: sourceId },
      extra: { newestReturned: newest, newestAlreadySaved: newestKnown },
    });
    // A serverless function can stop as soon as the step ends: send it first.
    await Sentry.flush(2000);
  } catch (err) {
    console.warn(`[poll] ${sourceId}: reporting the old copy to Sentry failed`, err);
  }
}
