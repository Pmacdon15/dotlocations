import "server-only";
import { sql } from "@/lib/db";
import type { SightingImage } from "@/lib/images";

type ImageRow = {
  sighting_id: string;
  url: string;
  expires_at: string | Date | null;
  from_comment: boolean;
  scene: boolean | null;
};

/**
 * The photo links of each sighting's posts, in post order. Links that have
 * already expired are left out here, and the browser hides any that expire
 * later (the lists are cached). Before the post_images table exists (a
 * preview build runs before its migration), every sighting has none.
 */
export async function getImagesForSightings(sightingIds: string[]): Promise<Map<string, SightingImage[]>> {
  const out = new Map<string, SightingImage[]>();
  if (!sightingIds.length) return out;
  let rows: ImageRow[];
  try {
    rows = (await sql()`
      select p.sighting_id, i.url, i.expires_at, i.from_comment, i.scene
      from ingested_posts p
      join post_images i on i.source_id = p.source_id and i.post_id = p.post_id
      where p.sighting_id = any(${sightingIds})
        and (i.expires_at is null or i.expires_at > now())
      order by p.sighting_id, p.posted_at asc nulls last, i.position asc
    `) as ImageRow[];
  } catch (err) {
    if (isMissingSchema(err)) return out;
    throw err;
  }
  for (const r of rows) {
    const list = out.get(r.sighting_id) ?? [];
    list.push({
      url: r.url,
      expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
      fromComment: r.from_comment,
      scene: r.scene,
    });
    out.set(r.sighting_id, list);
  }
  return out;
}

/** Postgres "undefined table" (42P01) or "undefined column" (42703). */
function isMissingSchema(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === "42P01" || code === "42703";
}
