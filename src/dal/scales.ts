import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { sql } from "@/lib/db";
import { sourceLinkFor } from "@/lib/ingest/sources";
import { BLOCK_HOURS, BLOCKS_PER_DAY, emptyPattern, PATTERN_DAYS, type ScaleReportSummary } from "@/lib/scale-status";
import { isScaleId, SCALES } from "@/lib/scales";

export const SCALES_TAG = "scales";

type LatestRow = {
  scale_id: string;
  status: "open" | "closed";
  source: string;
  post_url: string | null;
  post_source_id: string | null;
  post_id: string | null;
  created_at: string | Date;
};

type MoveRow = { scale_id: string; to_lat: number; to_lng: number };

type PatternRow = { scale_id: string; status: "open" | "closed"; dow: number; block: number; n: number };

/**
 * The newest report, the weekday pattern and any adjusted position for every scale. Shared by all
 * visitors, so it is cached and tagged; reports call updateTag(SCALES_TAG).
 * Whether the newest report is still fresh is worked out on the client.
 */
export async function getScaleReports(): Promise<ScaleReportSummary[]> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 600 });
  cacheTag(SCALES_TAG);

  const db = sql();
  const [latest, pattern, moves] = (await Promise.all([
    db`
      select l.scale_id, l.status, l.source, l.post_url, l.created_at,
             p.source_id as post_source_id, p.post_id
      from (
        select distinct on (scale_id) scale_id, status, source, post_url, created_at
        from scale_reports
        order by scale_id, created_at desc
      ) l
      left join lateral (
        -- The ingested post the report was read from: same time, same scale.
        select ip.source_id, ip.post_id
        from ingested_posts ip
        where l.source <> 'manual'
          and ip.posted_at = l.created_at
          and ip.parsed->>'scale_id' = l.scale_id
        order by (ip.post_url is not null) desc
        limit 1
      ) p on true
    `,
    // One vote per person (or post) per scale, status and hour, so a single
    // visitor tapping again and again can't skew the usual hours.
    db`
      select scale_id, status,
        extract(dow from local)::int as dow,
        (extract(hour from local)::int / ${BLOCK_HOURS})::int as block,
        count(distinct coalesce(user_id, client_hash, post_url, id::text) || date_trunc('hour', local)::text)::int as n
      from (
        select *, created_at at time zone 'America/Edmonton' as local from scale_reports
        where created_at > now() - make_interval(days => ${PATTERN_DAYS})
      ) r
      group by 1, 2, 3, 4
    `,
    db`
      select distinct on (scale_id) scale_id, to_lat, to_lng
      from scale_moves
      order by scale_id, created_at desc
    `,
  ])) as [LatestRow[], PatternRow[], MoveRow[]];

  const summaries = new Map<string, ScaleReportSummary>(
    SCALES.map((s) => [s.id, { scaleId: s.id, latest: null, pattern: emptyPattern(), position: null }]),
  );
  for (const r of latest) {
    const summary = summaries.get(r.scale_id);
    if (!summary || (r.status !== "open" && r.status !== "closed")) continue;
    summary.latest = {
      status: r.status,
      at: new Date(r.created_at).toISOString(),
      source: r.source,
      sourceLink: r.source === "manual" ? null : sourceLinkFor(r.post_source_id, r.post_id, r.post_url),
    };
  }
  for (const r of pattern) {
    const summary = isScaleId(r.scale_id) ? summaries.get(r.scale_id) : undefined;
    if (!summary || (r.status !== "open" && r.status !== "closed")) continue;
    const cell = Number(r.dow) * BLOCKS_PER_DAY + Number(r.block);
    if (cell >= 0 && cell < summary.pattern[r.status].length) summary.pattern[r.status][cell] += Number(r.n);
  }
  for (const r of moves) {
    const summary = summaries.get(r.scale_id);
    if (summary) summary.position = { lat: Number(r.to_lat), lng: Number(r.to_lng) };
  }
  return [...summaries.values()];
}
