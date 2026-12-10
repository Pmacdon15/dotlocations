import { connection, type NextRequest } from "next/server";
import { z } from "zod";
import { isInAlberta } from "@/lib/geo";
import { searchAlbertaLocations } from "@/lib/location-search";

const querySchema = z.object({
  q: z.string().trim().min(2).max(120),
  lat: z.coerce.number().finite().optional(),
  lng: z.coerce.number().finite().optional(),
});

/** Autocomplete search for Alberta towns, highways, roads, and addresses. */
export async function GET(request: NextRequest) {
  await connection();

  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    q: sp.get("q") ?? "",
    lat: sp.get("lat") ?? undefined,
    lng: sp.get("lng") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json({ places: [], degraded: false });
  }

  const { q, lat, lng } = parsed.data;
  const bias = lat != null && lng != null && isInAlberta(lat, lng) ? { lat, lng } : null;
  const result = await searchAlbertaLocations(q, bias);

  return Response.json(result, {
    headers: {
      "Cache-Control": result.degraded ? "no-store" : "public, max-age=300",
    },
  });
}
