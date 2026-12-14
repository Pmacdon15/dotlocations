import "server-only";
import { sql } from "@/lib/db";
import type { ReportSource } from "@/lib/record-sighting";
import type { ScaleStatus } from "@/lib/scale-status";

/** The same person saying the same thing about a scale again within this window is ignored. */
export const SCALE_REPEAT_WINDOW_MIN = 30;

/** One visitor can't be at two scales at once: a report about another scale this soon is refused. */
export const SCALE_SWITCH_WINDOW_MIN = 10;

export type ScaleReportResult = { status: "recorded" } | { status: "repeat" } | { status: "elsewhere" };

/**
 * Records that a scale is open or closed. A visitor (or post) repeating the
 * same status for the same scale within SCALE_REPEAT_WINDOW_MIN is ignored,
 * so the usual-hours pattern isn't inflated by repeat taps.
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

  const person = input.userId ?? input.clientHash ?? null;
  if (person) {
    const elsewhere = (await db`
      select 1 from scale_reports
      where scale_id <> ${input.scaleId}
        and coalesce(user_id, client_hash) = ${person}
        and created_at > now() - make_interval(mins => ${SCALE_SWITCH_WINDOW_MIN})
      limit 1
    `) as unknown[];
    if (elsewhere.length) return { status: "elsewhere" };
  }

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

  await db`
    insert into scale_reports (scale_id, status, source, user_id, client_hash, post_url, created_at)
    values (${input.scaleId}, ${input.status}, ${input.source}, ${input.userId ?? null},
            ${input.clientHash ?? null}, ${input.postUrl ?? null}, ${reportedAt})
  `;
  return { status: "recorded" };
}
