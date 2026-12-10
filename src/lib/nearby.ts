import { distanceMeters } from "@/lib/geo";

export type LatLng = { lat: number; lng: number };

export const NEARBY_RADII_KM = [25, 50, 100] as const;
export type NearbyRadiusKm = (typeof NEARBY_RADII_KM)[number];
export const DEFAULT_NEARBY_RADIUS_KM: NearbyRadiusKm = 50;

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type CompassDirection = (typeof COMPASS)[number];

export type WithDistance<T> = T & {
  distanceM: number;
  bearing: CompassDirection;
};

/** Human-friendly distance ("450 m", "4.2 km", "52 km"). */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "0 m";
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** 8-point compass bearing from `from` to `to`. */
export function compassDirection(from: LatLng, to: LatLng): CompassDirection {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

/** Annotates items with distance + compass bearing from `origin`, sorted closest first. */
export function withDistance<T extends LatLng>(origin: LatLng, items: readonly T[]): WithDistance<T>[] {
  return items
    .map((item) => ({
      ...item,
      distanceM: distanceMeters(origin, item),
      bearing: compassDirection(origin, item),
    }))
    .sort((a, b) => a.distanceM - b.distanceM);
}

/**
 * Splits visible sightings into those within `radiusKm` of `origin` and, when
 * none are inside the radius, the single closest sighting anywhere in Alberta.
 */
export function summarizeNearby<T extends LatLng & { state: "active" | "unconfirmed" }>(
  origin: LatLng,
  sightings: readonly T[],
  radiusKm: number,
): {
  withinRadius: WithDistance<T>[];
  closestOutside: WithDistance<T> | null;
  activeWithinCount: number;
} {
  const sorted = withDistance(origin, sightings);
  const maxMeters = radiusKm * 1000;
  const withinRadius = sorted.filter((s) => s.distanceM <= maxMeters);
  const closestOutside = withinRadius.length === 0 ? (sorted[0] ?? null) : null;
  const activeWithinCount = withinRadius.filter((s) => s.state === "active").length;
  return { withinRadius, closestOutside, activeWithinCount };
}

/** Matches current DOT sightings by label, road, or direction for instant autocomplete. */
export function matchSightings<T extends { label: string | null; road: string | null; direction: string | null }>(
  query: string,
  sightings: readonly T[],
  limit = 3,
): T[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const matched: T[] = [];
  for (const s of sightings) {
    const haystack = [s.label, s.road, s.direction].filter(Boolean).join(" ").toLowerCase();
    if (!haystack) continue;
    if (tokens.every((t) => haystack.includes(t))) {
      matched.push(s);
      if (matched.length >= limit) break;
    }
  }
  return matched;
}
