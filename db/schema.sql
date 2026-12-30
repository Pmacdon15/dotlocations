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
CREATE INDEX sightings_first_reported_idx ON sightings (first_reported_at ASC);

CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sighting_id uuid NOT NULL REFERENCES sightings(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('manual', 'facebook', 'reddit', 'x', 'instagram', 'threads', 'bluesky', 'tiktok')),
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  note text,
  -- 'sighting' = a report or "Still there"; 'not_there' = says the spot is gone
  kind text NOT NULL DEFAULT 'sighting' CHECK (kind IN ('sighting', 'not_there')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_sighting_created_idx ON reports (sighting_id, created_at ASC);
CREATE INDEX reports_not_there_idx ON reports (sighting_id, created_at) WHERE kind = 'not_there';
CREATE INDEX reports_user_idx ON reports (user_id, created_at DESC);
CREATE INDEX reports_client_idx ON reports (client_hash, created_at DESC);

CREATE TABLE ingested_posts (
  source_id text NOT NULL,
  post_id text NOT NULL,
  posted_at timestamptz,
  outcome text NOT NULL,
  parsed jsonb,
  sighting_id uuid REFERENCES sightings(id) ON DELETE SET NULL,
  post_url text,       -- link to the original social post
  comment_count integer,           -- comments on the post when last read (Facebook)
  comments_seen integer,           -- comment_count at the last comments read
  comment_checks smallint NOT NULL DEFAULT 0,
  comments_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, post_id)
);
CREATE INDEX ingested_posts_posted_at_idx ON ingested_posts (posted_at);

-- Links to the photos in a post and its comments (no files are stored).
CREATE TABLE post_images (
  source_id text NOT NULL,
  post_id text NOT NULL,
  image_key text NOT NULL,     -- the photo's file name: the same for every size and re-signed link
  url text NOT NULL,           -- the newest link to it
  expires_at timestamptz,      -- when that link stops working, read from the link; null if it doesn't say
  from_comment boolean NOT NULL DEFAULT false,
  scene boolean,               -- Claude: a photo of the roadside scene? null until judged
  position smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, post_id, image_key),
  FOREIGN KEY (source_id, post_id) REFERENCES ingested_posts (source_id, post_id) ON DELETE CASCADE
);

-- A source that keeps coming back as an old copy; Sentry hears about it only
-- after hours (src/lib/ingest/stale-feed.ts). A current read deletes the row.
CREATE TABLE feed_staleness (
  source_id text PRIMARY KEY,
  stale_since timestamptz NOT NULL DEFAULT now(),
  stale_polls integer NOT NULL DEFAULT 1,
  last_newest timestamptz,
  newest_known timestamptz
);

CREATE TABLE sighting_moves (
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
CREATE INDEX sighting_moves_sighting_idx ON sighting_moves (sighting_id, created_at DESC);
CREATE INDEX sighting_moves_client_idx ON sighting_moves (client_hash, created_at DESC);

CREATE TABLE scale_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id text NOT NULL,  -- an id from src/lib/scales.ts
  status text NOT NULL CHECK (status IN ('open', 'closed')),
  source text NOT NULL CHECK (source IN ('manual', 'facebook', 'reddit', 'x', 'instagram', 'threads', 'bluesky', 'tiktok')),
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  post_url text,       -- link to the social post it came from
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scale_reports_scale_created_idx ON scale_reports (scale_id, created_at DESC);
CREATE INDEX scale_reports_client_idx ON scale_reports (client_hash, created_at DESC);

CREATE TABLE scale_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id text NOT NULL,  -- an id from src/lib/scales.ts; the newest move is where it shows
  from_lat double precision NOT NULL,
  from_lng double precision NOT NULL,
  to_lat double precision NOT NULL,
  to_lng double precision NOT NULL,
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scale_moves_scale_idx ON scale_moves (scale_id, created_at DESC);
CREATE INDEX scale_moves_client_idx ON scale_moves (client_hash, created_at DESC);

CREATE TABLE ai_bot_rate_limits (
  bot_key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 1,
  PRIMARY KEY (bot_key, window_start)
);
CREATE INDEX ai_bot_rate_limits_window_idx ON ai_bot_rate_limits (window_start);

CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  label text,
  radius_km integer NOT NULL DEFAULT 50 CHECK (radius_km BETWEEN 5 AND 500),
  notify_scales boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  last_notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_enabled_idx
  ON push_subscriptions (enabled) WHERE enabled = true;
CREATE INDEX push_subscriptions_user_idx
  ON push_subscriptions (user_id, updated_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX push_subscriptions_client_idx
  ON push_subscriptions (client_hash, updated_at DESC) WHERE client_hash IS NOT NULL;

CREATE TABLE push_deliveries (
  subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, event_key)
);
CREATE INDEX push_deliveries_created_idx ON push_deliveries (created_at DESC);

-- Changes to an existing database go in db/migrations/ (numbered, idempotent),
-- and are also folded into the CREATE statements above. Production builds apply
-- them automatically (scripts/migrate.mjs) and record each one in the
-- schema_migrations table, which that script creates.
