import { ALBERTA_BOUNDS, distanceMeters, isInAlberta } from "@/lib/geo";

export type Place = {
  lat: number;
  lng: number;
  displayName: string;
  /** False when only the town or one of the roads was found, not the spot itself. */
  precise: boolean;
};

type Box = { west: number; north: number; east: number; south: number };
type LatLng = { lat: number; lng: number };
type Hit = {
  lat: string;
  lon: string;
  display_name: string;
  category?: string;
  geojson?: { type: string; coordinates: unknown };
};

/** Two roads whose closest points are further apart than this don't meet. */
const MAX_INTERSECTION_GAP_M = 1500;
/** How far around the town to look for the two roads (about 30 km). */
const TOWN_BOX_DEG = { lat: 0.3, lng: 0.45 };
/** "A & B", "A and B", "A at B", "A @ B", "A / B". */
const INTERSECTION = /^(.+?)\s+(?:&|and|at|@|\/)\s+(.+)$/i;

/**
 * Interim geocoder: OpenStreetMap Nominatim, limited to Alberta. Fine for the
 * low volume of an hourly poll (their policy: max 1 request/second, a real
 * User-Agent). Swap for Mapbox or Google once the map provider is chosen.
 *
 * Nominatim can't resolve intersections ("Glenmore Trail & Stoney Trail,
 * Calgary") — it finds nothing, or only the town. So for "A & B, Town" it
 * looks up both roads near the town and pins the point where they meet,
 * falling back to one road or the town (marked not precise).
 */
export async function geocodeInAlberta(query: string): Promise<Place | null> {
  const parts = splitIntersection(query);
  if (parts) {
    const meet = await findIntersection(parts.a, parts.b, parts.area);
    if (meet) return meet;
  }

  const [hit] = await search(query, ALBERTA_BOUNDS, 1);
  const place = hit ? toPlace(hit) : null;
  if (place) return place;

  if (parts) {
    // One road near the town is closer than the town itself; the town beats nothing.
    const area = parts.area ? `, ${parts.area}` : ", Alberta";
    for (const q of [`${parts.b}${area}`, `${parts.a}${area}`, parts.area].filter(Boolean)) {
      const [h] = await search(q, ALBERTA_BOUNDS, 1);
      const p = h ? toPlace(h) : null;
      if (p) return { ...p, precise: false };
    }
  }
  return null;
}

/** "Glenmore Trail & Stoney Trail, Calgary, Alberta" → roads and the rest. */
export function splitIntersection(query: string): { a: string; b: string; area: string } | null {
  const [head, ...rest] = query.split(",").map((s) => s.trim());
  const m = head.match(INTERSECTION);
  if (!m) return null;
  const area = rest.filter((s) => !/^(alberta|ab|canada)$/i.test(s)).join(", ");
  return { a: expandRoad(m[1]), b: expandRoad(m[2]), area };
}

/** OSM names highways "Highway 63", not "Hwy 63". */
export function expandRoad(road: string): string {
  return road.replace(/\b(?:hwy|hiway|hw)\b\.?\s*#?\s*/i, "Highway ").trim();
}

async function findIntersection(a: string, b: string, area: string): Promise<Place | null> {
  let box: Box = ALBERTA_BOUNDS;
  if (area) {
    const [town] = await search(`${area}, Alberta`, ALBERTA_BOUNDS, 1);
    if (!town) return null;
    const lat = Number(town.lat);
    const lng = Number(town.lon);
    box = {
      south: lat - TOWN_BOX_DEG.lat,
      north: lat + TOWN_BOX_DEG.lat,
      west: lng - TOWN_BOX_DEG.lng,
      east: lng + TOWN_BOX_DEG.lng,
    };
  }
  const roadA = (await search(`${a}, Alberta`, box, 20, true)).flatMap(hitPoints);
  if (roadA.length === 0) return null;
  const roadB = (await search(`${b}, Alberta`, box, 20, true)).flatMap(hitPoints);
  const meet = closestPoint(roadA, roadB);
  if (!meet || meet.gap > MAX_INTERSECTION_GAP_M || !isInAlberta(meet.lat, meet.lng)) return null;
  return { lat: meet.lat, lng: meet.lng, displayName: `${a} & ${b}${area ? `, ${area}` : ""}`, precise: true };
}

/** The midpoint of the closest pair of points between two roads, and how far apart they are. */
export function closestPoint(a: LatLng[], b: LatLng[]): (LatLng & { gap: number }) | null {
  let best: (LatLng & { gap: number }) | null = null;
  for (const p of a) {
    for (const q of b) {
      const gap = distanceMeters(p, q);
      if (!best || gap < best.gap) best = { lat: (p.lat + q.lat) / 2, lng: (p.lng + q.lng) / 2, gap };
    }
  }
  return best;
}

/** Every vertex of a hit's shape (GeoJSON is [lng, lat]); its centre if it has none. */
export function hitPoints(hit: Hit): LatLng[] {
  const out: LatLng[] = [];
  const walk = (c: unknown) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === "number" && typeof c[1] === "number") out.push({ lat: c[1], lng: c[0] });
    else c.forEach(walk);
  };
  walk(hit.geojson?.coordinates);
  return out.length ? out : [{ lat: Number(hit.lat), lng: Number(hit.lon) }];
}

function toPlace(hit: Hit): Place | null {
  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  if (!isInAlberta(lat, lng)) return null;
  // A town or boundary is only roughly where the sighting is.
  const precise = hit.category !== "place" && hit.category !== "boundary";
  return { lat, lng, displayName: hit.display_name, precise };
}

let lastRequest = 0;

async function search(q: string, box: Box, limit: number, shapes = false): Promise<Hit[]> {
  const wait = lastRequest + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();

  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    countrycodes: "ca",
    viewbox: `${box.west},${box.north},${box.east},${box.south}`,
    bounded: "1",
    limit: String(limit),
  });
  if (shapes) params.set("polygon_geojson", "1");
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { "User-Agent": "dotlocations.patmac.ca (Alberta DOT sightings map)" },
  });
  if (!res.ok) throw new Error(`Geocoder ${res.status}`);
  return (await res.json()) as Hit[];
}
