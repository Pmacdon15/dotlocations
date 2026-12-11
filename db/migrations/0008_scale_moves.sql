-- 2026-12-11: let visitors correct where a weigh scale is ("Adjust location").
-- The official coordinates in src/lib/scales.ts stay the reference; the newest
-- move for a scale is where its icon shows. Moves stay within 3 km of the
-- official spot (src/lib/move-rules.ts). Every move is logged with where the
-- icon was before, so a bad one can be spotted and undone by hand. Written by
-- moveScale() in src/lib/move-scale.ts, read by src/dal/scales.ts. Safe to re-run.
CREATE TABLE IF NOT EXISTS scale_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id text NOT NULL,
  from_lat double precision NOT NULL,
  from_lng double precision NOT NULL,
  to_lat double precision NOT NULL,
  to_lng double precision NOT NULL,
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scale_moves_scale_idx ON scale_moves (scale_id, created_at DESC);
CREATE INDEX IF NOT EXISTS scale_moves_client_idx ON scale_moves (client_hash, created_at DESC);
