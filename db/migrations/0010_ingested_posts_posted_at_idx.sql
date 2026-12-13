-- 2026-12-13: Finds the post a weigh scale report was read from (same
-- posted_at as the report's created_at), so scale reports can link to it.
-- Applied on the production deploy by scripts/migrate.mjs. Safe to re-run.
CREATE INDEX IF NOT EXISTS ingested_posts_posted_at_idx ON ingested_posts (posted_at);
