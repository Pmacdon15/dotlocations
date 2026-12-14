import "server-only";
import { sql } from "@/lib/db";
import type { ReportSource } from "@/lib/record-sighting";
import type { ScaleStatus } from "@/lib/scale-status";
import { couldReachScale, getScale, SCALE_SWITCH_WINDOW_MS } from "@/lib/scales";

/** The same person saying the same thing about a scale again within this window is ignored. */
export const SCALE_REPEAT_WINDOW_MIN = 30;

export type ScaleReportResult =
  | { status: "recorded" }
  | { status: "repeat" }
  /** The same visitor reported another scale too far away to have driven from in the time since. */
  | { status: "too_far"; otherScaleId: string };

/**
 * Records that a scale is open or closed. A visitor (or post) repeating the
 * same status for the same scale within SCALE_REPEAT_WINDOW_MIN is ignored,
 * so the usual-hours pattern isn't inflated by repeat taps. A visitor who just
 * reported a different scale, too far away to have driven from since, is
 * turned away.
 */
export async function recordScaleReport(input: {
  scaleId: string;
  status: ScaleStatus;
  source: ReportSource;
  userId?: string | null;
  clientHash?: string | null;
  postUrl?: string | null;
  /** When it was seen. Defaults to now; social posts use the post time. */
  reportedAt?: Date;
}): Promise<ScaleReportResult> {
  const db = sql();
  const reportedAt = (input.reportedAt ?? new Date()).toISOString();
  // Who said it: the signed-in user, else the hashed IP, else the post (so a
  // retried workflow step doesn't record the same post twice).
  const voter = input.userId ?? input.clientHash ?? input.postUrl ?? null;

  if (voter) {
    const repeat = (await db`
      select 1 from scale_reports
      where scale_id = ${input.scaleId} and status = ${input.status}
        and coalesce(user_id, client_hash, post_url) = ${voter}
        and created_at between ${reportedAt}::timestamptz - make_interval(mins => ${SCALE_REPEAT_WINDOW_MIN})
                           and ${reportedAt}::timestamptz + make_interval(mins => ${SCALE_REPEAT_WINDOW_MIN})
      limit 1
    `) as unknown[];
    if (repeat.length) return { status: "repeat" };
  }

  // A person can only be at one scale at a time. Social posts are exempt: one
  // post can name several scales, and different posts come from different people.
  const person = input.userId ?? input.clientHash ?? null;
  const here = getScale(input.scaleId);
  if (person && here) {
    const [last] = (await db`
      select scale_id, created_at from scale_reports
      where coalesce(user_id, client_hash) = ${person}
        and scale_id <> ${input.scaleId}
        and created_at > ${reportedAt}::timestamptz - make_interval(secs => ${SCALE_SWITCH_WINDOW_MS / 1000})
        and created_at <= ${reportedAt}::timestamptz
      order by created_at desc
      limit 1
    `) as { scale_id: string; created_at: string | Date }[];
    const there = last ? getScale(last.scale_id) : undefined;
    if (there && !couldReachScale(there, here, Date.parse(reportedAt) - new Date(last.created_at).getTime())) {
      return { status: "too_far", otherScaleId: there.id };
    }
  }

  await db`
    insert into scale_reports (scale_id, status, source, user_id, client_hash, post_url, created_at)
    values (${input.scaleId}, ${input.status}, ${input.source}, ${input.userId ?? null},
            ${input.clientHash ?? null}, ${input.postUrl ?? null}, ${reportedAt})
  `;
  return { status: "recorded" };
}
