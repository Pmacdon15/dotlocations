import { connection } from "next/server";
import { getScaleReports } from "@/dal/scales";
import { getVisibleSightings } from "@/dal/sightings";
import { withFallback } from "@/lib/fallback";
import { buildKml } from "@/lib/kml";

/** Live KML of current sightings and the weigh scales, for Google My Maps / Google Earth. */
export async function GET() {
  await connection();
  const { data: sightings, failed } = await withFallback("getVisibleSightings (kml)", [], getVisibleSightings);
  if (failed) {
    return new Response("Sightings are temporarily unavailable.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60" },
    });
  }
  // Scales still list without their status if their reports fail to load.
  const { data: scaleReports } = await withFallback("getScaleReports (kml)", [], getScaleReports);
  return new Response(buildKml(sightings, Date.now(), scaleReports), {
    headers: {
      "Content-Type": "application/vnd.google-earth.kml+xml; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}
