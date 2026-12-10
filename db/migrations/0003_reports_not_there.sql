-- 2026-12-10: "Not there" votes. A report row with kind = 'not_there' says the
-- DOT spot is gone. A vote made after a sighting's last_confirmed_at greys it
-- out (see sightingState in src/lib/lifecycle.ts); a new report or "Still
-- there" restarts the clock, which clears the votes and turns it red again.
-- Read by getVisibleSightings() in src/dal/sightings.ts. Apply to production
-- before merging the code that reads it. Safe to re-run.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'sighting';
DO $$ BEGIN
  ALTER TABLE reports ADD CONSTRAINT reports_kind_check CHECK (kind IN ('sighting', 'not_there'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS reports_not_there_idx ON reports (sighting_id, created_at) WHERE kind = 'not_there';
