import { ALBERTA_BOUNDS, distanceMeters, isInAlberta } from "@/lib/geo";
import { SITE_DOMAIN } from "@/lib/site";

export type LocationSuggestion = {
  id: string;
  name: string;
  subtitle: string;
  label: string;
  lat: number;
  lng: number;
  /** Suggested Google Maps zoom level when focusing this place. */
  zoom: number;
};

type PhotonProperties = {
  osm_type?: string;
  osm_id?: number;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  name?: string;
  housenumber?: string;
  street?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  country?: string;
  countrycode?: string;
  postcode?: string;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: PhotonProperties;
};

type PhotonResponse = {
  features?: PhotonFeature[];
};

type NominatimHit = {
  place_id?: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category?: string;
  type?: string;
  address?: {
    house_number?: string;
    road?: string;
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    county?: string;
    state?: string;
  };
};

const USER_AGENT = `${SITE_DOMAIN} (Alberta DOT sightings map)`;
const ALBERTA_BBOX = `${ALBERTA_BOUNDS.west},${ALBERTA_BOUNDS.south},${ALBERTA_BOUNDS.east},${ALBERTA_BOUNDS.north}`;
const DEDUPE_DISTANCE_M = 5000;

/** Expands common Alberta road shorthand so OSM/Photon matches highways reliably. */
export function normalizeLocationQuery(raw: string): string {
  return raw
    .trim()
    .replace(/\b(?:qe\s*2|qe\s*ii)\b/gi, "Queen Elizabeth II Highway")
    .replace(/\b(?:hwy|hiway|hw)\b\.?\s*#?\s*/gi, "Highway ")
    .replace(/\s+/g, " ");
}

function zoomForType(type?: string, osmKey?: string, osmValue?: string): number {
  if (type === "county" || type === "state") return 10;
  if (type === "city" || type === "town" || osmValue === "city" || osmValue === "town") return 11;
  if (
    type === "village" ||
    type === "locality" ||
    type === "district" ||
    osmValue === "village" ||
    osmValue === "hamlet"
  ) {
    return 12;
  }
  if (type === "house" || osmKey === "highway") return 13;
  return 12;
}

function isAlbertaState(state?: string, countrycode?: string): boolean {
  if (countrycode && countrycode.toUpperCase() !== "CA") return false;
  if (state) {
    const normalized = state.trim().toLowerCase();
    return normalized === "alberta" || normalized === "ab";
  }
  return true;
}

/** Parses and deduplicates a Photon GeoJSON FeatureCollection into Alberta location suggestions. */
export function parsePhotonResponse(data: PhotonResponse, limit = 6): LocationSuggestion[] {
  const results: LocationSuggestion[] = [];
  for (const feature of data.features ?? []) {
    const coords = feature.geometry?.coordinates;
    const p = feature.properties;
    if (!coords || coords.length < 2 || !p) continue;

    const [lng, lat] = coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isInAlberta(lat, lng)) continue;
    if (!isAlbertaState(p.state, p.countrycode)) continue;

    const streetAddress = [p.housenumber, p.street].filter(Boolean).join(" ").trim();
    const isCounty = p.type === "county" || p.osm_value === "county";
    const baseName = p.name?.trim() || streetAddress || p.city?.trim() || p.locality?.trim();
    if (!baseName) continue;

    const name =
      isCounty && !/\b(county|district|municipality|m\.?d\.?)\b/i.test(baseName) ? `${baseName} County` : baseName;

    const subtitleParts: string[] = [];
    const addPart = (value?: string) => {
      const v = value?.trim();
      if (!v) return;
      const lower = v.toLowerCase();
      if (lower === name.toLowerCase()) return;
      if (subtitleParts.some((existing) => existing.toLowerCase() === lower)) return;
      subtitleParts.push(v);
    };

    if (p.name && streetAddress && streetAddress.toLowerCase() !== p.name.trim().toLowerCase()) {
      addPart(streetAddress);
    }
    addPart(p.locality || p.district);
    addPart(p.city);
    if (!p.city && !isCounty) addPart(p.county);
    addPart(p.state || "Alberta");

    const subtitle = subtitleParts.join(", ");
    const label = subtitle ? `${name}, ${subtitle}` : name;

    // Skip near-duplicate segments of the same highway/street or repeated place entries.
    const dup = results.some(
      (existing) =>
        existing.name.toLowerCase() === name.toLowerCase() &&
        (existing.subtitle.toLowerCase() === subtitle.toLowerCase() ||
          distanceMeters(existing, { lat, lng }) < DEDUPE_DISTANCE_M),
    );
    if (dup) continue;

    const id = p.osm_type && p.osm_id != null ? `${p.osm_type}:${p.osm_id}` : `${lat.toFixed(5)},${lng.toFixed(5)}`;

    results.push({
      id,
      name,
      subtitle,
      label,
      lat,
      lng,
      zoom: zoomForType(p.type, p.osm_key, p.osm_value),
    });

    if (results.length >= limit) break;
  }
  return results;
}

export function parseNominatimResponse(hits: NominatimHit[], limit = 6): LocationSuggestion[] {
  const results: LocationSuggestion[] = [];
  for (const hit of hits) {
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isInAlberta(lat, lng)) continue;
    if (hit.address?.state && !isAlbertaState(hit.address.state, "CA")) continue;

    const addr = hit.address;
    const streetAddress = [addr?.house_number, addr?.road].filter(Boolean).join(" ").trim();
    const parts = hit.display_name
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const name = hit.name?.trim() || streetAddress || parts[0];
    if (!name) continue;

    const locality = addr?.city || addr?.town || addr?.village || addr?.hamlet;
    const subtitleParts: string[] = [];
    for (const candidate of [locality, addr?.state || "Alberta"]) {
      if (!candidate) continue;
      if (candidate.toLowerCase() === name.toLowerCase()) continue;
      if (subtitleParts.some((x) => x.toLowerCase() === candidate.toLowerCase())) continue;
      subtitleParts.push(candidate);
    }
    const subtitle = subtitleParts.join(", ") || "Alberta";
    const label = `${name}, ${subtitle}`;

    const dup = results.some(
      (existing) =>
        existing.name.toLowerCase() === name.toLowerCase() &&
        distanceMeters(existing, { lat, lng }) < DEDUPE_DISTANCE_M,
    );
    if (dup) continue;

    results.push({
      id: hit.place_id != null ? `nom:${hit.place_id}` : `${lat.toFixed(5)},${lng.toFixed(5)}`,
      name,
      subtitle,
      label,
      lat,
      lng,
      zoom: zoomForType(hit.type, hit.category, hit.type),
    });

    if (results.length >= limit) break;
  }
  return results;
}

export type SearchLocationsResult = {
  places: LocationSuggestion[];
  degraded: boolean;
};

/**
 * Autocomplete Alberta locations via Photon (OSM search-as-you-type), with a
 * graceful Nominatim fallback if Photon is unreachable.
 */
export async function searchAlbertaLocations(
  rawQuery: string,
  bias?: { lat: number; lng: number } | null,
  limit = 6,
): Promise<SearchLocationsResult> {
  const query = normalizeLocationQuery(rawQuery);
  if (query.length < 2) return { places: [], degraded: false };

  const photonParams = new URLSearchParams({
    q: query,
    bbox: ALBERTA_BBOX,
    limit: String(Math.max(limit * 2, 12)),
    lang: "en",
  });
  if (bias && isInAlberta(bias.lat, bias.lng)) {
    photonParams.set("lat", bias.lat.toFixed(4));
    photonParams.set("lon", bias.lng.toFixed(4));
  }

  try {
    const res = await fetch(`https://photon.komoot.io/api/?${photonParams}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const data = (await res.json()) as PhotonResponse;
      return { places: parsePhotonResponse(data, limit), degraded: false };
    }
  } catch {
    // Fall through to Nominatim fallback.
  }

  try {
    const nomParams = new URLSearchParams({
      q: `${query}, Alberta`,
      format: "jsonv2",
      addressdetails: "1",
      countrycodes: "ca",
      viewbox: `${ALBERTA_BOUNDS.west},${ALBERTA_BOUNDS.north},${ALBERTA_BOUNDS.east},${ALBERTA_BOUNDS.south}`,
      bounded: "1",
      limit: String(limit),
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${nomParams}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const hits = (await res.json()) as NominatimHit[];
      return { places: parseNominatimResponse(hits, limit), degraded: false };
    }
  } catch {
    // Both upstream search providers failed.
  }

  return { places: [], degraded: true };
}
