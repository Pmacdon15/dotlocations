-- Applied to Neon project "dotlocations" (purple-poetry-54045810) on 2026-12-09.

CREATE TABLE sightings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  label text,
  road text,
  direction text,
  low_confidence boolean NOT NULL DEFAULT false,
  first_reported_at timestamptz NOT NULL DEFAULT now(),
  last_confirmed_at timestamptz NOT NULL DEFAULT now(),
  confirmation_count integer NOT NULL DEFAULT 1
);
CREATE INDEX sightings_last_confirmed_idx ON sightings (last_confirmed_at DESC);

CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sighting_id uuid NOT NULL REFERENCES sightings(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('manual', 'facebook')),
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_user_idx ON reports (user_id, created_at DESC);
CREATE INDEX reports_client_idx ON reports (client_hash, created_at DESC);

CREATE TABLE ingested_posts (
  source_id text NOT NULL,
  post_id text NOT NULL,
  posted_at timestamptz,
  outcome text NOT NULL,
  parsed jsonb,
  sighting_id uuid REFERENCES sightings(id) ON DELETE SET NULL,
  post_url text,       -- link to the original Facebook post
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, post_id)
);

-- 2026-12-09: link each sighting back to the Facebook post it came from.
ALTER TABLE ingested_posts ADD COLUMN IF NOT EXISTS post_url text;
