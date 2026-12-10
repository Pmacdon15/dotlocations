/** Rough bounding box for Alberta. Good enough to reject obvious misses. */
export const ALBERTA_BOUNDS = {
  south: 49.0,
  north: 60.0,
  west: -120.0,
  east: -110.0,
} as const;

/** Padded bounds used by the interactive map so border corridors stay visible. */
export const MAP_BOUNDS = {
  south: ALBERTA_BOUNDS.south - 2,
  north: ALBERTA_BOUNDS.north + 2,
  west: ALBERTA_BOUNDS.west - 4,
  east: ALBERTA_BOUNDS.east + 4,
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

export function isInMapBounds(lat: number, lng: number): boolean {
  return (
    lat >= MAP_BOUNDS.south &&
    lat <= MAP_BOUNDS.north &&
    lng >= MAP_BOUNDS.west &&
    lng <= MAP_BOUNDS.east
  );
}

/** User-facing message for a browser GeolocationPositionError code. */
export function geolocationErrorMessage(code?: number): string {
  if (code === 1) {
    return "Location access was blocked. Allow location in your browser to see yourself on the map.";
  }
  if (code === 3) return "Timed out finding your location. Try again.";
  return "Couldn't find your location right now.";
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
