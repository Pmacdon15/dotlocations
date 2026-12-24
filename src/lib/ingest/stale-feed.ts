import "server-only";
import * as Sentry from "@sentry/nextjs";
import { sql } from "@/lib/db";

/** Marks these events, so the Sentry poll doesn't start Claude on them (src/lib/ci/sentry-poll.ts). */
export const STALE_FEED_TAG = "stale_feed";

/** A source must have come back old for this long before Sentry hears about it. */
export const STALE_ALERT_AFTER_MS = 3 * 60 * 60 * 1000;
/**
 * ...and for at least this many polls in a row, so the long overnight gaps
 * between polls can't turn two bad reads into an alert.
 */
export const STALE_ALERT_AFTER_POLLS = 4;

export type FeedCheck = {
  /** Whether the newest read still had nothing as new as the newest saved post. */
  old: boolean;
  /** The newest post time that read returned. */
  newest: string | null;
  /** The newest post time already saved. */
  newestKnown: string;
};

/**
 * Records whether a source came back current, and tells Sentry once it has
 * come back old for STALE_ALERT_AFTER_MS and STALE_ALERT_AFTER_POLLS polls in
 * a row. A current read clears the record. Never throws: a database or
 * reporting problem must not stop the poll.
 */
export async function recordFeedCheck(sourceId: string, check: FeedCheck): Promise<void> {
  let row: { stale_since: string | Date; stale_polls: number } | undefined;
  try {
    const db = sql();
    if (!check.old) {
      const cleared = (await db`
        delete from feed_staleness where source_id = ${sourceId} returning stale_polls
      `) as { stale_polls: number }[];
      if (cleared.length) {
        console.info(`[poll] ${sourceId}: current again after ${cleared[0].stale_polls} old polls`);
      }
      return;
    }
    [row] = (await db`
      insert into feed_staleness (source_id, stale_since, stale_polls, last_newest, newest_known)
      values (${sourceId}, now(), 1, ${check.newest}, ${check.newestKnown})
      on conflict (source_id) do update set
        stale_polls = feed_staleness.stale_polls + 1,
        last_newest = excluded.last_newest,
        newest_known = excluded.newest_known
      returning stale_since, stale_polls
    `) as { stale_since: string | Date; stale_polls: number }[];
  } catch (err) {
    console.warn(`[poll] ${sourceId}: saving the feed check failed`, err);
    return;
  }
  if (!row) return;

  const staleForMs = Date.now() - new Date(row.stale_since).getTime();
  if (staleForMs < STALE_ALERT_AFTER_MS || row.stale_polls < STALE_ALERT_AFTER_POLLS) {
    console.warn(`[poll] ${sourceId}: still old after retries (${row.stale_polls} polls in a row)`);
    return;
  }
  await reportStaleFeed(sourceId, check, new Date(row.stale_since).toISOString(), row.stale_polls);
}

/**
 * Tells Sentry that a source keeps coming back as an old copy. Each source is
 * one Sentry issue, however many polls it affects.
 */
async function reportStaleFeed(sourceId: string, check: FeedCheck, staleSince: string, polls: number): Promise<void> {
  try {
    Sentry.captureMessage(`Facebook keeps returning an old copy of ${sourceId}`, {
      level: "error",
      fingerprint: ["stale-feed", sourceId],
      tags: { [STALE_FEED_TAG]: "true", source_id: sourceId },
      extra: {
        newestReturned: check.newest,
        newestAlreadySaved: check.newestKnown,
        staleSince,
        stalePolls: polls,
      },
    });
    // A serverless function can stop as soon as the step ends: send it first.
    await Sentry.flush(2000);
  } catch (err) {
    console.warn(`[poll] ${sourceId}: reporting the old copy to Sentry failed`, err);
  }
}
