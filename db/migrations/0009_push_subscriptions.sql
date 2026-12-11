-- 2026-12-11: Web Push subscriptions with per-user notification radius, plus
-- delivery deduplication so subscribers are alerted at most once per sighting
-- or scale-open window even when multiple social posts merge into the same spot.
-- Written by src/lib/push.ts, triggered by src/workflows/poll-sources.ts and
-- src/app/actions.ts. Safe to re-run.
CREATE TABLE IF NOT EXISTS push_subscriptions (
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
CREATE INDEX IF NOT EXISTS push_subscriptions_enabled_idx
  ON push_subscriptions (enabled) WHERE enabled = true;
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON push_subscriptions (user_id, updated_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_subscriptions_client_idx
  ON push_subscriptions (client_hash, updated_at DESC) WHERE client_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS push_deliveries (
  subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, event_key)
);
CREATE INDEX IF NOT EXISTS push_deliveries_created_idx ON push_deliveries (created_at DESC);
