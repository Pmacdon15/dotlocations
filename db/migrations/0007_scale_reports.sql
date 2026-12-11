-- 2026-12-11: Open/closed reports for Alberta's fixed weigh scales. The scales
-- themselves are a reviewed list in code (src/lib/scales.ts), so scale_id is
-- one of its ids rather than a foreign key. A report comes from a tap on the
-- site (source 'manual') or from a parsed social post (source = its platform,
-- post_url = the post). Read by src/dal/scales.ts: the newest report is the
-- current status for 3 hours, and the last 90 days give the "usually open"
-- pattern. Applied on the production deploy by scripts/migrate.mjs. Safe to re-run.
CREATE TABLE IF NOT EXISTS scale_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'closed')),
  source text NOT NULL CHECK (source IN ('manual', 'facebook', 'reddit', 'x', 'instagram', 'threads', 'bluesky', 'tiktok')),
  user_id text,        -- Clerk user id, only when signed in; never shown publicly
  client_hash text,    -- salted hash of the IP, for rate limiting only
  post_url text,       -- link to the social post it came from
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scale_reports_scale_created_idx ON scale_reports (scale_id, created_at DESC);
CREATE INDEX IF NOT EXISTS scale_reports_client_idx ON scale_reports (client_hash, created_at DESC);
