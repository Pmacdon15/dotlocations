-- 2026-12-09: Fixed-window hourly rate limit counters for AI crawlers/bots
-- (10 pulls per hour per bot family, enforced in src/proxy.ts).
-- Applied on the production deploy by scripts/migrate.mjs. Safe to re-run.
CREATE TABLE IF NOT EXISTS ai_bot_rate_limits (
  bot_key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 1,
  PRIMARY KEY (bot_key, window_start)
);
CREATE INDEX IF NOT EXISTS ai_bot_rate_limits_window_idx ON ai_bot_rate_limits (window_start);
