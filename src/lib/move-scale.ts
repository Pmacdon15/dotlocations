import "server-only";
import { sql } from "@/lib/db";
import { MOVE_RULES, scaleMoveProblem } from "@/lib/move-rules";
import type { MoveResult } from "@/lib/move-sighting";
import { getScale } from "@/lib/scales";

/**
 * "Adjust location" for a weigh scale. Scales live in code, so a move is a
 * logged row in scale_moves; the newest one is where the icon shows.
 */
export async function moveScale(input: {
  scaleId: string;
  lat: number;
  lng: number;
  userId?: string | null;
  clientHash: string;
}): Promise<MoveResult> {
  const scale = getScale(input.scaleId);
  if (!scale) return { ok: false, error: "Unknown scale." };
  const db = sql();

  const [state] = (await db`
    select
      (select id from scale_moves where scale_id = ${scale.id} order by created_at desc limit 1) as last_move_id,
      (select to_lat from scale_moves where scale_id = ${scale.id} order by created_at desc limit 1) as lat,
      (select to_lng from scale_moves where scale_id = ${scale.id} order by created_at desc limit 1) as lng,
      exists (
        select 1 from scale_moves
        where scale_id = ${scale.id}
          and created_at > now() - make_interval(mins => ${MOVE_RULES.lockMinutes})
          and client_hash is distinct from ${input.clientHash}
      ) as moved_by_other,
      (
        (select count(*) from scale_moves
         where client_hash = ${input.clientHash} and created_at > now() - interval '1 hour')
        +
        (select count(*) from sighting_moves
         where client_hash = ${input.clientHash} and created_at > now() - interval '1 hour')
      )::int as my_moves
  `) as {
    last_move_id: string | null;
    lat: number | null;
    lng: number | null;
    moved_by_other: boolean;
    my_moves: number;
  }[];

  const official = { lat: scale.lat, lng: scale.lng };
  const from = state.lat != null && state.lng != null ? { lat: Number(state.lat), lng: Number(state.lng) } : official;
  const problem = scaleMoveProblem({
    official,
    from,
    to: { lat: input.lat, lng: input.lng },
    myRecentMoves: Number(state.my_moves),
    movedByOtherRecently: state.moved_by_other,
  });
  if (problem) return { ok: false, error: problem };

  // Only saves if nobody else moved it since we read it.
  const moved = (await db`
    insert into scale_moves (scale_id, from_lat, from_lng, to_lat, to_lng, user_id, client_hash)
    select ${scale.id}, ${from.lat}, ${from.lng}, ${input.lat}, ${input.lng}, ${input.userId ?? null}, ${input.clientHash}
    where (select id from scale_moves where scale_id = ${scale.id} order by created_at desc limit 1)
      is not distinct from ${state.last_move_id}::uuid
    returning id
  `) as { id: string }[];
  if (!moved[0]) return { ok: false, error: "Someone just adjusted this one. Take another look and try again." };
  return { ok: true };
}
