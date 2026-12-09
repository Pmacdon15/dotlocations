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
    select id, lat, lng, label, road, direction, low_confidence,
           first_reported_at, last_confirmed_at, confirmation_count
    from sightings
    where last_confirmed_at > now() - interval '12 hours'
    order by last_confirmed_at desc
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
  }));
}
