import "server-only";
import { sql } from "@/lib/db";
import { MOVE_RULES, moveProblem } from "@/lib/move-rules";

export type MoveResult = { ok: true } | { ok: false; error: string };

/**
 * "Adjust location": moves a still-visible sighting to a corrected spot and
 * logs the move (with the old position) in sighting_moves. It doesn't restart
 * the sighting's timer or count as a report.
 */
export async function moveSighting(input: {
  sightingId: string;
  lat: number;
  lng: number;
  userId?: string | null;
  clientHash: string;
}): Promise<MoveResult> {
  const db = sql();

  const rows = (await db`
    select s.lat, s.lng,
      exists (
        select 1 from sighting_moves m
        where m.sighting_id = s.id
          and m.created_at > now() - make_interval(mins => ${MOVE_RULES.lockMinutes})
          and m.client_hash is distinct from ${input.clientHash}
      ) as moved_by_other,
      (
        select count(*)::int from sighting_moves m
        where m.client_hash = ${input.clientHash}
          and m.created_at > now() - interval '1 hour'
      ) as my_moves
    from sightings s
    where s.id = ${input.sightingId}
      and s.last_confirmed_at > now() - interval '12 hours'
  `) as { lat: number; lng: number; moved_by_other: boolean; my_moves: number }[];

  const current = rows[0];
  if (!current) return { ok: false, error: "That sighting has already timed out." };

  const from = { lat: Number(current.lat), lng: Number(current.lng) };
  const problem = moveProblem({
    from,
    to: { lat: input.lat, lng: input.lng },
    myRecentMoves: Number(current.my_moves),
    movedByOtherRecently: current.moved_by_other,
  });
  if (problem) return { ok: false, error: problem };

  // Only moves the pin if nobody else moved it since we read it.
  const moved = (await db`
    with moved as (
      update sightings set lat = ${input.lat}, lng = ${input.lng}, low_confidence = false
      where id = ${input.sightingId} and lat = ${from.lat} and lng = ${from.lng}
      returning id
    )
    insert into sighting_moves
      (sighting_id, from_lat, from_lng, to_lat, to_lng, user_id, client_hash)
    select id, ${from.lat}, ${from.lng}, ${input.lat}, ${input.lng},
           ${input.userId ?? null}, ${input.clientHash}
    from moved
    returning id
  `) as { id: string }[];
  if (!moved[0]) {
    return { ok: false, error: "Someone just adjusted this one. Take another look and try again." };
  }
  return { ok: true };
}
