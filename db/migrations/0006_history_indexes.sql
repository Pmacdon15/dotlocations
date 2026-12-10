-- 2026-12-10: Indexes supporting historical sighting timeline queries
-- (min(first_reported_at) bounds and per-sighting report histories).
-- Applied on the production deploy by scripts/migrate.mjs. Safe to re-run.
CREATE INDEX IF NOT EXISTS sightings_first_reported_idx ON sightings (first_reported_at ASC);
CREATE INDEX IF NOT EXISTS reports_sighting_created_idx ON reports (sighting_id, created_at ASC);
