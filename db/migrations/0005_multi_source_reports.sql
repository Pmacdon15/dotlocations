-- 2026-12-10: Allow automated sightings from all supported social platforms
-- (Facebook, Reddit, X, Instagram, Threads, Bluesky, TikTok) in addition to
-- manual community reports. Applied on the production deploy by
-- scripts/migrate.mjs. Safe to re-run.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'reports'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%source%'
  LOOP
    EXECUTE format('ALTER TABLE reports DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE reports ADD CONSTRAINT reports_source_check
    CHECK (source IN ('manual', 'facebook', 'reddit', 'x', 'instagram', 'threads', 'bluesky', 'tiktok'));
END $$;
