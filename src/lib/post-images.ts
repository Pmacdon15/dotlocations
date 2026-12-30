import "server-only";
import { sql } from "@/lib/db";
import { imageExpiry } from "@/lib/images";
import { type ExtractedImage, imageKey } from "@/lib/ingest/extract-images";

/**
 * Saves a post's photo links. A photo already saved (same file, maybe a
 * fresher link) gets the new link and expiry and keeps its judgement, so
 * reading comments again renews links that were about to expire.
 */
export async function savePostImages(sourceId: string, postId: string, images: ExtractedImage[]): Promise<number> {
  if (!images.length) return 0;
  const db = sql();
  const [{ n }] = (await db`
    select count(*)::int as n from post_images where source_id = ${sourceId} and post_id = ${postId}
  `) as { n: number }[];
  let position = n;
  for (const img of images) {
    const expiresAt = imageExpiry(img.url)?.toISOString() ?? null;
    await db`
      insert into post_images (source_id, post_id, image_key, url, expires_at, from_comment, position)
      values (${sourceId}, ${postId}, ${imageKey(img.url)}, ${img.url}, ${expiresAt}, ${img.fromComment}, ${position++})
      on conflict (source_id, post_id, image_key) do update set
        url = excluded.url, expires_at = excluded.expires_at, updated_at = now()
    `;
  }
  return images.length;
}

/**
 * Asks Claude which of a post's not-yet-judged photos show the roadside
 * scene, and saves the answers. Errors are logged, never thrown: a photo
 * that isn't judged is still shown, just after the scene photos.
 */
export async function judgePostImages(sourceId: string, postId: string): Promise<void> {
  try {
    const db = sql();
    const rows = (await db`
      select image_key, url from post_images
      where source_id = ${sourceId} and post_id = ${postId} and scene is null
        and (expires_at is null or expires_at > now())
      order by position
      limit 12
    `) as { image_key: string; url: string }[];
    if (!rows.length) return;
    const { judgeSceneImages } = await import("@/lib/ingest/judge-images");
    const judged = await judgeSceneImages(rows.map((r) => r.url));
    for (const [i, row] of rows.entries()) {
      const scene = judged[i];
      if (scene === null || scene === undefined) continue;
      await db`
        update post_images set scene = ${scene}
        where source_id = ${sourceId} and post_id = ${postId} and image_key = ${row.image_key}
      `;
    }
  } catch (err) {
    console.warn(`[photos] ${sourceId}: judging photos for post ${postId} failed`, err);
  }
}

/** Times a pinned Facebook post's comments are read at most (1 credit each). */
export const MAX_COMMENT_CHECKS = 3;
/** Least time between two reads of one post's comments. */
export const COMMENT_CHECK_GAP_MINUTES = 90;
/** Comment reads in one poll at most, whatever is due. */
export const MAX_COMMENT_READS_PER_POLL = 5;

export type CommentCheckCandidate = { source_id: string; post_id: string; post_url: string };

/**
 * Pinned Facebook posts whose comments are worth reading now: the sighting is
 * still on the map, the post has been read fewer than MAX_COMMENT_CHECKS
 * times, the last read was at least COMMENT_CHECK_GAP_MINUTES ago, and the
 * post has comments we haven't seen (or the count is unknown).
 */
export async function dueCommentChecks(sourceIds: string[]): Promise<CommentCheckCandidate[]> {
  if (!sourceIds.length) return [];
  return (await sql()`
    select p.source_id, p.post_id, p.post_url
    from ingested_posts p
    join sightings s on s.id = p.sighting_id
    where p.outcome = 'pinned'
      and p.source_id = any(${sourceIds})
      and p.post_url is not null
      and s.last_confirmed_at > now() - interval '12 hours'
      and p.posted_at > now() - interval '12 hours'
      and p.comment_checks < ${MAX_COMMENT_CHECKS}
      and (p.comments_checked_at is null
        or p.comments_checked_at < now() - make_interval(mins => ${COMMENT_CHECK_GAP_MINUTES}))
      and (p.comment_count is null or p.comment_count > coalesce(p.comments_seen, 0))
    order by p.posted_at desc
    limit ${MAX_COMMENT_READS_PER_POLL}
  `) as CommentCheckCandidate[];
}

/** Records a read of a post's comments, so it isn't read again too soon or too often. */
export async function recordCommentCheck(sourceId: string, postId: string, commentsSeen: number): Promise<void> {
  await sql()`
    update ingested_posts set
      comment_checks = comment_checks + 1,
      comments_checked_at = now(),
      comments_seen = greatest(coalesce(comment_count, 0), ${commentsSeen})
    where source_id = ${sourceId} and post_id = ${postId}
  `;
}

/**
 * Notes how many comments an already-saved post has now, from a group read
 * that costs nothing extra, so comments are only read again when new ones came in.
 */
export async function updateCommentCounts(sourceId: string, counts: { postId: string; commentCount: number }[]) {
  const db = sql();
  for (const { postId, commentCount } of counts) {
    await db`
      update ingested_posts set comment_count = ${commentCount}
      where source_id = ${sourceId} and post_id = ${postId} and outcome = 'pinned'
        and comment_count is distinct from ${commentCount}
    `;
  }
}
