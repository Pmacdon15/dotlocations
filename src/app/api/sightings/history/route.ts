import { connection, type NextRequest } from "next/server";
import { z } from "zod";
import { getHistoricalScaleReports, getHistoricalSightings } from "@/dal/history";
import { withFallback } from "@/lib/fallback";
import { MAX_HISTORY_WINDOW_MS } from "@/lib/history";
import { LATE_POST_MAX_MS } from "@/lib/lifecycle";

const querySchema = z.object({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});

/**
 * Returns historical sightings (and their confirmation / "Not there" timelines)
 * overlapping the requested `[from, to]` window (capped at 31 days), plus the
 * weigh-scale open/closed reports that decide each scale's status in it.
 */
export async function GET(request: NextRequest) {
  await connection();

  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    from: sp.get("from") ?? "",
    to: sp.get("to") ?? "",
  });

  if (!parsed.success) {
    return Response.json(
      { error: "Provide valid ISO timestamps for `from` and `to`.", sightings: [], degraded: false },
      { status: 400 },
    );
  }

  const fromMs = new Date(parsed.data.from).getTime();
  const toMs = new Date(parsed.data.to).getTime();
  if (fromMs > toMs) {
    return Response.json(
      { error: "`from` must be on or before `to`.", sightings: [], degraded: false },
      { status: 400 },
    );
  }

  if (toMs - fromMs > MAX_HISTORY_WINDOW_MS) {
    return Response.json(
      { error: "Requested range cannot exceed 31 days.", sightings: [], degraded: false },
      { status: 400 },
    );
  }

  const fromIso = new Date(fromMs).toISOString();
  const toIso = new Date(toMs).toISOString();

  const [{ data: sightings, failed }, { data: scaleReports, failed: scalesFailed }] = await Promise.all([
    withFallback("getHistoricalSightings", [], () => getHistoricalSightings(fromIso, toIso)),
    withFallback("getHistoricalScaleReports", [], () => getHistoricalScaleReports(fromIso, toIso)),
  ]);

  // Confirmations and votes stop after 12 hours, and a missed post is recorded
  // at its own time until the end of its day. Older windows can't change, so browsers and CDNs can safely cache them longer.
  const settledHistory = toMs < Date.now() - LATE_POST_MAX_MS;
  const cacheControl =
    failed || scalesFailed
      ? "no-store"
      : settledHistory
        ? "public, max-age=3600, stale-while-revalidate=86400"
        : "public, max-age=60, stale-while-revalidate=120";

  return Response.json(
    { sightings, scaleReports, from: fromIso, to: toIso, degraded: failed, scalesDegraded: scalesFailed },
    {
      headers: {
        "Cache-Control": cacheControl,
      },
    },
  );
}
