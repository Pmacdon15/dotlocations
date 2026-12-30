-- 2026-12-30: photos on sightings. Links to the photos in a social post and its
-- comments, as ScrapeCreators returned them (no files are stored), plus what
-- tells the poll when to look at a Facebook post's comments again.
-- Read by src/dal/sightings.ts and src/dal/history.ts; written by
-- src/lib/post-images.ts. Applied on the production deploy by
-- scripts/migrate.mjs. Safe to re-run.
CREATE TABLE IF NOT EXISTS post_images (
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

ALTER TABLE ingested_posts ADD COLUMN IF NOT EXISTS comment_count integer;       -- comments on the post when last read
ALTER TABLE ingested_posts ADD COLUMN IF NOT EXISTS comments_seen integer;       -- comment_count at the last comments read
ALTER TABLE ingested_posts ADD COLUMN IF NOT EXISTS comment_checks smallint NOT NULL DEFAULT 0;
ALTER TABLE ingested_posts ADD COLUMN IF NOT EXISTS comments_checked_at timestamptz;
