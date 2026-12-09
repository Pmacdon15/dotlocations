-- 2026-12-09: link each sighting back to the Facebook post it came from.
-- Read by getVisibleSightings() in src/dal/sightings.ts. Applied to production
-- Neon (purple-poetry-54045810) by hand on 2026-12-09 after the site crashed
-- with "column p.post_url does not exist". Safe to re-run.
ALTER TABLE ingested_posts ADD COLUMN IF NOT EXISTS post_url text;
