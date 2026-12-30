import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { SCALES_TAG } from "@/dal/scales";
import { getImagesForSightings } from "@/dal/sighting-images";
import { SIGHTINGS_TAG } from "@/dal/sightings";
import { sql } from "@/lib/db";
import {
  type HistoricalSighting,
  type HistoryBounds,
  MAX_HISTORY_WINDOW_MS,
  normalizeReportEvents,
  type RawReportEvent,
} from "@/lib/history";
import { sourceLinkFor } from "@/lib/ingest/sources";
import { type HistoricalScaleReport, STATUS_FRESH_FOR_MS } from "@/lib/scale-status";
import { isScaleId } from "@/lib/scales";

type HistoryRow = {
  id: string;
  lat: number;
  lng: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  low_confidence: boolean;
  first_reported_at: string | Date;
  last_confirmed_at: string | Date;
  post_url: string | null;
  post_source_id: string | null;
  post_id: string | null;
  events: RawReportEvent[] | string | null;
};

type BoundsRow = {
  earliest_at: string | Date | null;
  total_sightings: number;
};

function parseEvents(raw: HistoryRow["events"]): RawReportEvent[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RawReportEvent[]) : [];
  } catch {
    return [];
  }
}

/**
 * Earliest recorded sighting timestamp and total sighting count so the history
 * date picker can show how far back recorded history goes.
 */
export async function getHistoryBounds(): Promise<HistoryBounds> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  cacheTag(SIGHTINGS_TAG);

  const [row] = (await sql()`
    select min(first_reported_at) as earliest_at,
           count(*)::int as total_sightings
    from sightings
  `) as BoundsRow[];

  return {
    earliestAt: row?.earliest_at ? new Date(row.earliest_at).toISOString() : null,
    totalSightings: Number(row?.total_sightings ?? 0),
  };
}

/**
 * Every sighting that was visible at any point during `[fromIso, toIso]`,
 * along with its chronological confirmation and "Not there" timestamps so the
 * client can scrub smoothly through any timestamp in the window at 60 fps.
 */
export async function getHistoricalSightings(fromIso: string, toIso: string): Promise<HistoricalSighting[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 120, expire: 3600 });
  cacheTag(SIGHTINGS_TAG);

  const fromMs = new Date(fromIso).getTime();
  const toMs = new Date(toIso).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) return [];

  const boundedFromIso =
    toMs - fromMs > MAX_HISTORY_WINDOW_MS ? new Date(toMs - MAX_HISTORY_WINDOW_MS).toISOString() : fromIso;

  const rows = (await sql()`
    with matched as (
      select s.id, s.lat, s.lng, s.label, s.road, s.direction, s.low_confidence,
             s.first_reported_at, s.last_confirmed_at,
             p.post_url, p.source_id as post_source_id, p.post_id
      from sightings s
      left join lateral (
        select p.post_url, p.source_id, p.post_id
        from ingested_posts p
        where p.sighting_id = s.id
        order by (p.post_url is not null) desc, p.posted_at desc nulls last
        limit 1
      ) p on true
      where s.first_reported_at <= ${toIso}::timestamptz
        and s.last_confirmed_at > ${boundedFromIso}::timestamptz - interval '12 hours'
      order by s.last_confirmed_at desc
      limit 1000
    )
    select m.id, m.lat, m.lng, m.label, m.road, m.direction, m.low_confidence,
           m.first_reported_at, m.last_confirmed_at,
           m.post_url, m.post_source_id, m.post_id,
           coalesce(r.events, '[]'::json) as events
    from matched m
    left join lateral (
      select json_agg(
        json_build_object(
          'kind', rep.kind,
          'at', rep.created_at,
          'voter', md5(coalesce(rep.user_id, rep.client_hash, rep.id::text))
        )
        order by rep.created_at asc
      ) as events
      from reports rep
      where rep.sighting_id = m.id
        and rep.created_at <= ${toIso}::timestamptz
    ) r on true
    order by m.last_confirmed_at desc
  `) as HistoryRow[];

  const images = await getImagesForSightings(rows.map((r) => r.id));
  return rows.map((r) => {
    const firstReportedAt = new Date(r.first_reported_at).toISOString();
    const lastConfirmedAt = new Date(r.last_confirmed_at).toISOString();
    const { confirmations, notThereEvents } = normalizeReportEvents(
      parseEvents(r.events),
      firstReportedAt,
      lastConfirmedAt,
    );

    return {
      id: r.id,
      lat: Number(r.lat),
      lng: Number(r.lng),
      label: r.label,
      road: r.road,
      direction: r.direction,
      lowConfidence: r.low_confidence,
      firstReportedAt,
      lastConfirmedAt,
      confirmations,
      notThereEvents,
      sourceLink: sourceLinkFor(r.post_source_id, r.post_id, r.post_url),
      images: images.get(r.id) ?? [],
    };
  });
}

type ScaleReportRow = {
  scale_id: string;
  status: "open" | "closed";
  source: string;
  post_url: string | null;
  post_source_id: string | null;
  post_id: string | null;
  created_at: string | Date;
};

/**
 * Every weigh-scale open/closed report that can decide a scale's status during
 * `[fromIso, toIso]`: those made in the window, plus those from the
 * STATUS_FRESH_FOR_MS before it, which still count at the window's start.
 */
export async function getHistoricalScaleReports(fromIso: string, toIso: string): Promise<HistoricalScaleReport[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 120, expire: 3600 });
  cacheTag(SCALES_TAG);

  const fromMs = new Date(fromIso).getTime();
  const toMs = new Date(toIso).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) return [];

  const boundedFromMs = Math.max(fromMs, toMs - MAX_HISTORY_WINDOW_MS);
  const sinceIso = new Date(boundedFromMs - STATUS_FRESH_FOR_MS).toISOString();

  const rows = (await sql()`
    select r.scale_id, r.status, r.source, r.post_url, r.created_at,
           p.source_id as post_source_id, p.post_id
    from scale_reports r
    left join lateral (
      -- The ingested post the report was read from: same time, same scale.
      select ip.source_id, ip.post_id
      from ingested_posts ip
      where r.source <> 'manual'
        and ip.posted_at = r.created_at
        and ip.parsed->>'scale_id' = r.scale_id
      order by (ip.post_url is not null) desc
      limit 1
    ) p on true
    where r.created_at > ${sinceIso}::timestamptz
      and r.created_at <= ${toIso}::timestamptz
    order by r.created_at asc
    limit 5000
  `) as ScaleReportRow[];

  const out: HistoricalScaleReport[] = [];
  for (const r of rows) {
    if (!isScaleId(r.scale_id) || (r.status !== "open" && r.status !== "closed")) continue;
    out.push({
      scaleId: r.scale_id,
      status: r.status,
      at: new Date(r.created_at).toISOString(),
      source: r.source,
      sourceLink: r.source === "manual" ? null : sourceLinkFor(r.post_source_id, r.post_id, r.post_url),
    });
  }
  return out;
}
