-- 2026-12-10: let visitors correct where a sighting is ("Adjust location").
-- Every move is logged with where the pin was before, so a bad move can be
-- spotted and undone by hand. Written by moveSighting() in
-- src/lib/move-sighting.ts. Only the "Adjust location" action needs this
-- table; page reads don't touch it. Safe to re-run.
CREATE TABLE IF NOT EXISTS sighting_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sighting_id uuid NOT NULL REFERENCES sightings(id) ON DELETE CASCADE,
  from_lat double precision NOT NULL,
  from_lng double precision NOT NULL,
  to_lat double precision NOT NULL,
  to_lng double precision NOT NULL,
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sighting_moves_sighting_idx ON sighting_moves (sighting_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sighting_moves_client_idx ON sighting_moves (client_hash, created_at DESC);
