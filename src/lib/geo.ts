/** Rough bounding box for Alberta. Good enough to reject obvious misses. */
export const ALBERTA_BOUNDS = {
  south: 49.0,
  north: 60.0,
  west: -120.0,
  east: -110.0,
} as const;

export const ALBERTA_CENTER: [number, number] = [53.5, -114.5];

/** Two reports closer than this are treated as the same sighting. */
export const MERGE_RADIUS_M = 500;

export function isInAlberta(lat: number, lng: number): boolean {
  return (
    lat >= ALBERTA_BOUNDS.south &&
    lat <= ALBERTA_BOUNDS.north &&
    lng >= ALBERTA_BOUNDS.west &&
    lng <= ALBERTA_BOUNDS.east
  );
}

export function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Opens Google Maps with a pin at the spot, ready to navigate. */
export function googleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export const DIRECTIONS = ["NB", "SB", "EB", "WB", "Both"] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Wraps a map heading (clockwise degrees from north) into `[0, 360)`. */
export function normalizeHeading(heading: number | null | undefined): number {
  if (typeof heading !== "number" || !Number.isFinite(heading)) return 0;
  return ((heading % 360) + 360) % 360 || 0;
}

/** True when the map is effectively facing north (within 0.5°) and flat (un-tilted). */
export function isNorthUp(heading: number | null | undefined, tilt: number | null | undefined = 0): boolean {
  const h = normalizeHeading(heading);
  const fromNorth = Math.min(h, 360 - h);
  const safeTilt = typeof tilt === "number" && Number.isFinite(tilt) ? Math.abs(tilt) : 0;
  return fromNorth < 0.5 && safeTilt < 0.5;
}

/** CSS rotation (degrees) that keeps the north arrow pointing toward true north. */
export function northArrowRotation(heading: number | null | undefined): number {
  const h = normalizeHeading(heading);
  return h === 0 ? 0 : -h;
}

/** Accessible label / tooltip describing the map's current orientation and reset action. */
export function northArrowLabel(
  heading: number | null | undefined,
  tilt: number | null | undefined = 0,
): string {
  const h = normalizeHeading(heading);
  const fromNorth = Math.min(h, 360 - h);
  if (fromNorth >= 0.5) {
    const degrees = Math.round(h) % 360;
    return `Map rotated ${degrees}° — click to reset north`;
  }
  const safeTilt = typeof tilt === "number" && Number.isFinite(tilt) ? Math.abs(tilt) : 0;
  if (safeTilt >= 0.5) {
    return "Map is tilted — click to reset to top-down north";
  }
  return "North is up — click to reset map orientation";
}
