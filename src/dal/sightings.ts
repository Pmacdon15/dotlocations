import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { sql } from "@/lib/db";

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
  /** The newest Facebook post behind this sighting, if it came from one. */
  postUrl: string | null;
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
  post_url: string | null;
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
           (select p.post_url from ingested_posts p
            where p.sighting_id = s.id and p.post_url is not null
            order by p.posted_at desc nulls last
            limit 1) as post_url
    from sightings s
    where s.last_confirmed_at > now() - interval '12 hours'
    order by s.last_confirmed_at desc
    limit 500
  `) as Row[];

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
    postUrl: r.post_url,
  }));
}
