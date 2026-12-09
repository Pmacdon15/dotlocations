import { connection } from "next/server";
import { getVisibleSightings } from "@/dal/sightings";
import { buildKml } from "@/lib/kml";

/** Live KML of current sightings, for Google My Maps / Google Earth. */
export async function GET() {
  await connection();
  const sightings = await getVisibleSightings();
  return new Response(buildKml(sightings, Date.now()), {
    headers: {
      "Content-Type": "application/vnd.google-earth.kml+xml; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}
