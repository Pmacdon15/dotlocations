import { ALBERTA_BOUNDS, isInAlberta } from "@/lib/geo";

/**
 * Interim geocoder: OpenStreetMap Nominatim, limited to Alberta. Fine for the
 * low volume of an hourly poll (their policy: max 1 request/second, a real
 * User-Agent). Swap for Mapbox or Google once the map provider is chosen.
 */
export async function geocodeInAlberta(
  query: string,
): Promise<{ lat: number; lng: number; displayName: string } | null> {
  const { west, north, east, south } = ALBERTA_BOUNDS;
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    countrycodes: "ca",
    viewbox: `${west},${north},${east},${south}`,
    bounded: "1",
    limit: "1",
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { "User-Agent": "dotlocations.patmac.ca (Alberta DOT sightings map)" },
  });
  if (!res.ok) throw new Error(`Geocoder ${res.status}`);
  const [hit] = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  if (!hit) return null;

  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  return isInAlberta(lat, lng) ? { lat, lng, displayName: hit.display_name } : null;
}
