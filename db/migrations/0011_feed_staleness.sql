-- 2026-12-24: Tracks a source that keeps coming back as an old copy (Facebook's
-- logged-out view of a group), so Sentry hears about it only after hours.
-- Applied on the production deploy by scripts/migrate.mjs. Safe to re-run.
CREATE TABLE IF NOT EXISTS feed_staleness (
  source_id text PRIMARY KEY,
  stale_since timestamptz NOT NULL DEFAULT now(),
  stale_polls integer NOT NULL DEFAULT 1,
  last_newest timestamptz,   -- newest post time the latest old read returned
  newest_known timestamptz   -- newest post time already saved
);
