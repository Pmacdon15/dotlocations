import "server-only";
import { sql } from "@/lib/db";
import { MERGE_RADIUS_M } from "@/lib/geo";
import type { SourcePlatform } from "@/lib/ingest/sources";

export type ReportSource = "manual" | SourcePlatform;

export type NewReport = {
  lat: number;
  lng: number;
  label?: string | null;
  road?: string | null;
  direction?: string | null;
  lowConfidence?: boolean;
  source: ReportSource;
  userId?: string | null;
  clientHash?: string | null;
  note?: string | null;
  /** When the sighting was seen. Defaults to now; social posts use the post time. */
  confirmedAt?: Date;
};

/**
 * Records a report. If a still-visible sighting (seen in the last 12 h) is
 * within MERGE_RADIUS_M, the report joins it and restarts its clock — this is
 * what revives a greyed-out pin. Otherwise a new sighting is created.
 */
export async function recordSighting(input: NewReport): Promise<{ sightingId: string; merged: boolean }> {
  const db = sql();
  const confirmedAt = (input.confirmedAt ?? new Date()).toISOString();
  const lowConfidence = input.lowConfidence ?? false;

  const nearby = (await db`
    with candidates as (
      select id,
        2 * 6371000 * asin(sqrt(
          power(sin(radians(lat - ${input.lat}) / 2), 2) +
          cos(radians(${input.lat})) * cos(radians(lat)) *
          power(sin(radians(lng - ${input.lng}) / 2), 2)
        )) as meters
      from sightings
      where last_confirmed_at > now() - interval '12 hours'
    )
    select id from candidates
    where meters < ${MERGE_RADIUS_M}
    order by meters
    limit 1
  `) as { id: string }[];

  let sightingId: string;
  let merged = false;

  if (nearby[0]) {
    merged = true;
    sightingId = nearby[0].id;
    await db`
      update sightings set
        last_confirmed_at = greatest(last_confirmed_at, ${confirmedAt}::timestamptz),
        confirmation_count = confirmation_count + 1,
        low_confidence = low_confidence and ${lowConfidence},
        road = coalesce(road, ${input.road ?? null}),
        direction = coalesce(direction, ${input.direction ?? null}),
        label = coalesce(label, ${input.label ?? null})
      where id = ${sightingId}
    `;
  } else {
    const inserted = (await db`
      insert into sightings
        (lat, lng, label, road, direction, low_confidence, first_reported_at, last_confirmed_at)
      values
        (${input.lat}, ${input.lng}, ${input.label ?? null}, ${input.road ?? null},
         ${input.direction ?? null}, ${lowConfidence}, ${confirmedAt}, ${confirmedAt})
      returning id
    `) as { id: string }[];
    sightingId = inserted[0].id;
  }

  await db`
    insert into reports (sighting_id, source, user_id, client_hash, note, created_at)
    values (${sightingId}, ${input.source}, ${input.userId ?? null},
            ${input.clientHash ?? null}, ${input.note ?? null}, ${confirmedAt})
  `;

  return { sightingId, merged };
}

/** "Still there": restarts the clock on a sighting that hasn't timed out. */
export async function confirmSighting(input: {
  sightingId: string;
  userId?: string | null;
  clientHash?: string | null;
}): Promise<boolean> {
  const db = sql();
  const updated = (await db`
    update sightings set
      last_confirmed_at = now(),
      confirmation_count = confirmation_count + 1
    where id = ${input.sightingId}
      and last_confirmed_at > now() - interval '12 hours'
    returning id
  `) as { id: string }[];
  if (!updated[0]) return false;

  await db`
    insert into reports (sighting_id, source, user_id, client_hash)
    values (${input.sightingId}, 'manual', ${input.userId ?? null}, ${input.clientHash ?? null})
  `;
  return true;
}

export type NotThereResult = { status: "recorded" } | { status: "already_voted" } | { status: "not_found" };

/**
 * "Not there": a vote that the spot is gone. Only votes made after the
 * sighting's last confirmation count (see sightingState), and each person
 * (signed-in user, else hashed IP) counts once until it is confirmed again.
 */
export async function markNotThere(input: {
  sightingId: string;
  userId?: string | null;
  clientHash?: string | null;
}): Promise<NotThereResult> {
  const db = sql();
  const voter = input.userId ?? input.clientHash ?? null;
  const rows = (await db`
    select s.id,
      exists (
        select 1 from reports r
        where r.sighting_id = s.id
          and r.kind = 'not_there'
          and r.created_at > s.last_confirmed_at
          and coalesce(r.user_id, r.client_hash) = ${voter}
      ) as voted
    from sightings s
    where s.id = ${input.sightingId}
      and s.last_confirmed_at > now() - interval '12 hours'
  `) as { id: string; voted: boolean }[];
  if (!rows[0]) return { status: "not_found" };
  if (rows[0].voted) return { status: "already_voted" };

  await db`
    insert into reports (sighting_id, source, user_id, client_hash, kind)
    values (${input.sightingId}, 'manual', ${input.userId ?? null}, ${input.clientHash ?? null}, 'not_there')
  `;
  return { status: "recorded" };
}

/** Sighting reports, confirmations and scale reports from one person in the last `minutes`. */
export async function recentReportCount(clientHash: string, minutes: number) {
  const rows = (await sql()`
    select (
      (select count(*) from reports
       where client_hash = ${clientHash} and created_at > now() - make_interval(mins => ${minutes}))
      +
      (select count(*) from scale_reports
       where client_hash = ${clientHash} and created_at > now() - make_interval(mins => ${minutes}))
    )::int as n
  `) as { n: number }[];
  return rows[0]?.n ?? 0;
}
