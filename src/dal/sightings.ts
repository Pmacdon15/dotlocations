import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getImagesForSightings } from "@/dal/sighting-images";
import { sql } from "@/lib/db";
import type { SightingImage } from "@/lib/images";
import { type SourceLink, sourceLinkFor } from "@/lib/ingest/sources";

export type Sighting = {
  id: string;
  lat: number;
  lng: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  lowConfidence: boolean;
  firstReportedAt: string;
  lastConfirmedAt: string;
  confirmationCount: number;
  /** People who said "Not there" since the last confirmation (see sightingState). */
  notThereVotes: number;
  /**
   * The newest social post behind this sighting, or its group/community when
   * the post can't be linked. Null for sightings that only came from the site.
   */
  sourceLink: SourceLink | null;
  /** Photo links from the posts behind it (see src/lib/images.ts); filter with visibleImages before showing. */
  images: SightingImage[];
};

type Row = {
  id: string;
  lat: number;
  lng: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  low_confidence: boolean;
  first_reported_at: string | Date;
  last_confirmed_at: string | Date;
  confirmation_count: number;
  not_there_votes: number;
  post_url: string | null;
  post_source_id: string | null;
  post_id: string | null;
};

export const SIGHTINGS_TAG = "sightings";

/**
 * Every sighting still inside its 12-hour window. Shared by all visitors, so it
 * is cached and tagged; reports call updateTag(SIGHTINGS_TAG). Active vs grey
 * is worked out on the client from `lastConfirmedAt`, so the cache never has
 * to know the current time.
 */
export async function getVisibleSightings(): Promise<Sighting[]> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 600 });
  cacheTag(SIGHTINGS_TAG);

  const rows = (await sql()`
    select s.id, s.lat, s.lng, s.label, s.road, s.direction, s.low_confidence,
           s.first_reported_at, s.last_confirmed_at, s.confirmation_count,
           p.post_url, p.source_id as post_source_id, p.post_id,
           v.not_there_votes
    from sightings s
    left join lateral (
      select p.post_url, p.source_id, p.post_id from ingested_posts p
      where p.sighting_id = s.id
      order by (p.post_url is not null) desc, p.posted_at desc nulls last
      limit 1
    ) p on true
    left join lateral (
      select count(distinct coalesce(r.user_id, r.client_hash))::int as not_there_votes
      from reports r
      where r.sighting_id = s.id
        and r.kind = 'not_there'
        and r.created_at > s.last_confirmed_at
    ) v on true
    where s.last_confirmed_at > now() - interval '12 hours'
    order by s.last_confirmed_at desc
    limit 500
  `) as Row[];

  const images = await getImagesForSightings(rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    lat: Number(r.lat),
    lng: Number(r.lng),
    label: r.label,
    road: r.road,
    direction: r.direction,
    lowConfidence: r.low_confidence,
    firstReportedAt: new Date(r.first_reported_at).toISOString(),
    lastConfirmedAt: new Date(r.last_confirmed_at).toISOString(),
    confirmationCount: Number(r.confirmation_count),
    notThereVotes: Number(r.not_there_votes ?? 0),
    sourceLink: sourceLinkFor(r.post_source_id, r.post_id, r.post_url),
    images: images.get(r.id) ?? [],
  }));
}
