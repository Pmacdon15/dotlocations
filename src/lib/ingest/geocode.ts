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
type Hit = { lat: string; lon: string; display_name: string; category?: string };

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
 * finds the town, asks OpenStreetMap's Overpass API for both roads' ways near
 * it, and pins the point where they come closest,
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

/** OSM names highways "Highway 63", not "Hwy 63"; QE2 is Highway 2. */
export function expandRoad(road: string): string {
  const r = road.trim();
  if (/^(?:the\s+)?(?:qe\s*(?:2|ii)|queen\s+elizabeth(?:\s+ii)?(?:\s+highway)?)$/i.test(r)) return "Highway 2";
  return r.replace(/\b(?:hwy|hiway|hw)\b\.?\s*#?\s*/i, "Highway ").trim();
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
  let ways: Way[];
  try {
    ways = await overpassWaysNear(a, b, box);
  } catch (err) {
    // Overpass is a shared free service; when it's busy, fall back to Nominatim.
    console.warn("[geocode] Overpass failed", err);
    return null;
  }
  const meet = closestPoint(
    ways.filter((w) => roadMatches(a, w.tags)).flatMap((w) => w.geometry),
    ways.filter((w) => roadMatches(b, w.tags)).flatMap((w) => w.geometry),
  );
  if (!meet || meet.gap > MAX_INTERSECTION_GAP_M || !isInAlberta(meet.lat, meet.lng)) return null;
  return { lat: meet.lat, lng: meet.lng, displayName: `${a} & ${b}${area ? `, ${area}` : ""}`, precise: true };
}

type Way = { tags: Record<string, string>; geometry: LatLng[] };

/** How far from the named road a placement may be and still be moved onto it. */
export const SNAP_MAX_M = 8000;

/**
 * Moves a placement onto the road the post names. The model's coordinates
 * come from memory and can land on the town ("Hwy 16 WB Acheson" pinned in
 * Acheson, 2 km south of Hwy 16); OpenStreetMap knows where the road is.
 * Leaves the place as it is when the road isn't found nearby or Overpass fails.
 */
export async function snapToRoad(place: Place, road: string | null, direction?: string | null): Promise<Place> {
  if (!road?.trim()) return place;
  const name = expandRoad(road);
  let ways: Way[];
  try {
    ways = await overpassWaysAround(name, place, SNAP_MAX_M);
  } catch (err) {
    console.warn("[geocode] Overpass failed while snapping to road", err);
    return place;
  }
  const snap = nearestOnRoad(
    place,
    ways.filter((w) => roadMatches(name, w.tags)),
    direction,
  );
  if (!snap || snap.distance > SNAP_MAX_M || !isInAlberta(snap.lat, snap.lng)) return place;
  return { ...place, lat: snap.lat, lng: snap.lng };
}

const DIRECTION_BEARING: Record<string, number> = { NB: 0, EB: 90, SB: 180, WB: 270 };
/** A carriageway this far off the travel direction carries the other direction. */
const MAX_BEARING_DIFF = 75;

/**
 * The closest point on any of the road's ways, skipping ramps. On a divided
 * highway it keeps to the carriageway for the travel direction when there is one.
 */
export function nearestOnRoad(
  point: LatLng,
  ways: Way[],
  direction?: string | null,
): (LatLng & { distance: number }) | null {
  const main = ways.filter((w) => !/_link$/.test(w.tags.highway ?? ""));
  const target = direction ? DIRECTION_BEARING[direction] : undefined;
  let best: (LatLng & { distance: number }) | null = null;
  let bestAnyDir: (LatLng & { distance: number }) | null = null;
  for (const way of main) {
    const oneway = way.tags.oneway === "yes" || way.tags.oneway === "-1";
    for (let i = 1; i < way.geometry.length; i++) {
      let a = way.geometry[i - 1];
      let b = way.geometry[i];
      if (way.tags.oneway === "-1") [a, b] = [b, a];
      const p = nearestOnSegment(point, a, b);
      if (!bestAnyDir || p.distance < bestAnyDir.distance) bestAnyDir = p;
      if (target !== undefined && oneway && angleDiff(bearing(a, b), target) > MAX_BEARING_DIFF) continue;
      if (!best || p.distance < best.distance) best = p;
    }
  }
  return best ?? bestAnyDir;
}

/** Closest point to `p` on segment a–b, on a local flat projection (fine at a few km). */
function nearestOnSegment(p: LatLng, a: LatLng, b: LatLng): LatLng & { distance: number } {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const ax = (a.lng - p.lng) * k;
  const ay = a.lat - p.lat;
  const bx = (b.lng - p.lng) * k;
  const by = b.lat - p.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  const q = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  return { ...q, distance: distanceMeters(p, q) };
}

function bearing(a: LatLng, b: LatLng): number {
  const k = Math.cos((a.lat * Math.PI) / 180);
  return ((Math.atan2((b.lng - a.lng) * k, b.lat - a.lat) * 180) / Math.PI + 360) % 360;
}

function angleDiff(x: number, y: number): number {
  const d = Math.abs(x - y) % 360;
  return d > 180 ? 360 - d : d;
}

/** Ways of one road within `radius` metres of a point (OpenStreetMap Overpass API). */
async function overpassWaysAround(road: string, at: LatLng, radius: number): Promise<Way[]> {
  const data = `[out:json][timeout:25];
way["highway"]${overpassFilter(road)}(around:${radius},${at.lat.toFixed(5)},${at.lng.toFixed(5)});
out tags geom;`;
  return overpassQuery(data);
}

/** Ways of each road that pass within the max gap of the other road (OpenStreetMap Overpass API). */
async function overpassWaysNear(a: string, b: string, box: Box): Promise<Way[]> {
  const bbox = [box.south, box.west, box.north, box.east].map((n) => n.toFixed(4)).join(",");
  const data = `[out:json][timeout:25];
way["highway"]${overpassFilter(a)}(${bbox})->.a;
way["highway"]${overpassFilter(b)}(${bbox})->.b;
(way.a(around.b:${MAX_INTERSECTION_GAP_M});way.b(around.a:${MAX_INTERSECTION_GAP_M}););
out tags geom;`;
  return overpassQuery(data);
}

async function overpassQuery(data: string): Promise<Way[]> {
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ data }),
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}`);
  const body = (await res.json()) as {
    elements?: { tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
  };
  return (body.elements ?? []).map((e) => ({
    tags: e.tags ?? {},
    geometry: (e.geometry ?? []).map((g) => ({ lat: g.lat, lng: g.lon })),
  }));
}

/**
 * "Highway 63" matches a ref or name containing 63; anything else matches names
 * starting with it ("Glenmore Trail SW"). Plain POSIX regex: Overpass runs it too.
 */
export function roadPattern(road: string): { keys: string; value: RegExp } {
  const hwy = road.match(/^Highway\s+(\w+)$/i);
  if (hwy) return { keys: "^(ref|name)$", value: new RegExp(`(^|[^0-9])${hwy[1]}([^0-9A-Za-z]|$)`, "i") };
  return { keys: "^name$", value: new RegExp(`^${escapeRegex(road)}([^A-Za-z]|$)`, "i") };
}

function overpassFilter(road: string): string {
  const { keys, value } = roadPattern(road);
  return `[~"${keys}"~"${value.source.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}",i]`;
}

export function roadMatches(road: string, tags: Record<string, string>): boolean {
  const { keys, value } = roadPattern(road);
  const keyRe = new RegExp(keys);
  return Object.entries(tags).some(([k, v]) => keyRe.test(k) && value.test(v));
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function toPlace(hit: Hit): Place | null {
  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  if (!isInAlberta(lat, lng)) return null;
  // A town or boundary is only roughly where the sighting is.
  const precise = hit.category !== "place" && hit.category !== "boundary";
  return { lat, lng, displayName: hit.display_name, precise };
}

const USER_AGENT = "abdotwatch.com (Alberta DOT sightings map)";
let lastRequest = 0;

async function search(q: string, box: Box, limit: number): Promise<Hit[]> {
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
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!res.ok) throw new Error(`Geocoder ${res.status}`);
  return (await res.json()) as Hit[];
}
