/**
 * Alberta's fixed commercial-vehicle weigh scales, from the Sheriff Highway
 * Patrol's "Commercial vehicle inspection stations and offices" page
 * (SCALES_SOURCE_URL). Coordinates are the government's own. Branch offices are
 * left out; so are informal pull-outs, which show up as ordinary sightings.
 *
 *   VIS: vehicle inspection station, a staffed scale.
 *   MIS: mobile inspection station, an unstaffed scale site that officers
 *        open now and then.
 *
 * `road` is filled in only where OpenStreetMap puts the point on that highway
 * (checked 2026-12-11). Re-check against the source page now and then; ids are
 * stored in scale_reports, so never rename one, only add or retire.
 */
import { distanceMeters } from "@/lib/geo";

export const SCALES_SOURCE_URL = "https://www.alberta.ca/commercial-vehicle-inspection-stations-offices";
export const SCALES_VERIFIED_ON = "2026-12-11";

export type ScaleKind = "vis" | "mis";

export type Scale = {
  id: string;
  name: string;
  /** The town or locality the station is named after. */
  place: string;
  kind: ScaleKind;
  lat: number;
  lng: number;
  road: string | null;
  /** Other names people use for it in posts, e.g. Balzac for Airdrie VIS. */
  aliases?: readonly string[];
};

// biome-ignore format: one station per line is easier to review against the source.
export const SCALES = [
  { id: "airdrie-vis", name: "Airdrie VIS", place: "Airdrie", kind: "vis", lat: 51.23238, lng: -114.00024, road: "Hwy 2", aliases: ["Balzac"] },
  { id: "aldersyde-mis", name: "Aldersyde MIS", place: "Aldersyde", kind: "mis", lat: 50.69342, lng: -113.88484, road: null },
  { id: "ardrossan-vis", name: "Ardrossan VIS", place: "Ardrossan", kind: "vis", lat: 53.56944, lng: -113.0483, road: "Hwy 16" },
  { id: "atmore-vis", name: "Atmore VIS", place: "Atmore", kind: "vis", lat: 54.86392, lng: -112.54656, road: "Hwy 63" },
  { id: "bay-tree-mis", name: "Bay Tree MIS", place: "Bay Tree", kind: "mis", lat: 55.79826, lng: -119.97328, road: "Hwy 49" },
  { id: "burmis-vis", name: "Burmis VIS", place: "Burmis", kind: "vis", lat: 49.56751, lng: -114.26575, road: "Hwy 3" },
  { id: "castor-mis", name: "Castor MIS", place: "Castor", kind: "mis", lat: 52.19911, lng: -111.87272, road: "Hwy 12" },
  { id: "cheadle-mis", name: "Cheadle MIS", place: "Cheadle", kind: "mis", lat: 51.03827, lng: -113.57968, road: "Hwy 1" },
  { id: "claresholm-mis", name: "Claresholm MIS", place: "Claresholm", kind: "mis", lat: 50.03216, lng: -113.5845, road: "Hwy 2" },
  { id: "clyde-mis", name: "Clyde MIS", place: "Clyde", kind: "mis", lat: 54.15233, lng: -113.72283, road: "Hwy 18" },
  { id: "cochrane-mis", name: "Cochrane MIS", place: "Cochrane", kind: "mis", lat: 51.08741, lng: -114.48039, road: null },
  { id: "coutts-vis", name: "Coutts VIS", place: "Coutts", kind: "vis", lat: 49.00551, lng: -111.97562, road: "Hwy 4" },
  { id: "demmitt-vis", name: "Demmitt VIS", place: "Demmitt", kind: "vis", lat: 55.47303, lng: -119.96414, road: "Hwy 43" },
  { id: "dewinton-mis", name: "Dewinton MIS", place: "Dewinton", kind: "mis", lat: 50.83654, lng: -114.01196, road: "Hwy 2A" },
  { id: "drayton-valley-mis", name: "Drayton Valley MIS", place: "Drayton Valley", kind: "mis", lat: 53.20731, lng: -115.00601, road: null },
  { id: "dunmore-vis", name: "Dunmore VIS", place: "Dunmore", kind: "vis", lat: 49.97541, lng: -110.52506, road: "Hwy 1" },
  { id: "edson-mis", name: "Edson MIS", place: "Edson", kind: "mis", lat: 53.59032, lng: -116.00803, road: "Hwy 16" },
  { id: "fort-mcmurray-vis", name: "Fort McMurray VIS", place: "Fort McMurray", kind: "vis", lat: 56.51815, lng: -111.30992, road: "Hwy 881" },
  { id: "grande-prairie-mis", name: "Grande Prairie MIS", place: "Grande Prairie", kind: "mis", lat: 55.22364, lng: -118.7988, road: null },
  { id: "grimshaw-vis", name: "Grimshaw VIS", place: "Grimshaw", kind: "vis", lat: 56.28553, lng: -117.6452, road: "Hwy 35" },
  { id: "hanna-mis", name: "Hanna MIS", place: "Hanna", kind: "mis", lat: 51.62034, lng: -111.82611, road: "Hwy 36" },
  { id: "high-level-mis", name: "High Level MIS", place: "High Level", kind: "mis", lat: 58.47593, lng: -117.18679, road: "Hwy 35" },
  { id: "hinton-vis", name: "Hinton VIS", place: "Hinton", kind: "vis", lat: 53.28884, lng: -117.72574, road: "Hwy 16" },
  { id: "hoselaw-mis", name: "Hoselaw MIS", place: "Hoselaw", kind: "mis", lat: 54.18026, lng: -110.88728, road: null },
  { id: "jumping-pound-mis", name: "Jumping Pound MIS", place: "Jumping Pound", kind: "mis", lat: 51.10677, lng: -114.6309, road: "Hwy 1" },
  { id: "lac-la-biche-mis", name: "Lac La Biche MIS", place: "Lac La Biche", kind: "mis", lat: 54.772, lng: -111.92894, road: "Hwy 881" },
  { id: "leduc-vis", name: "Leduc VIS", place: "Leduc", kind: "vis", lat: 53.23219, lng: -113.57206, road: "Hwy 2" },
  { id: "morrin-vis", name: "Morrin VIS", place: "Morrin", kind: "vis", lat: 51.63205, lng: -112.7212, road: null },
  { id: "radway-vis", name: "Radway VIS", place: "Radway", kind: "vis", lat: 54.04438, lng: -113.02432, road: "Hwy 63" },
  { id: "red-deer-mis", name: "Red Deer MIS", place: "Red Deer", kind: "mis", lat: 52.29626, lng: -113.85911, road: null },
  { id: "red-earth-creek-mis", name: "Red Earth Creek MIS", place: "Red Earth Creek", kind: "mis", lat: 56.48841, lng: -115.33285, road: "Hwy 88" },
  { id: "rocky-mountain-house-mis", name: "Rocky Mountain House MIS", place: "Rocky Mountain House", kind: "mis", lat: 52.31875, lng: -114.84765, road: null },
  { id: "rycroft-mis", name: "Rycroft MIS", place: "Rycroft", kind: "mis", lat: 55.74861, lng: -118.69761, road: "Hwy 2" },
  { id: "slave-lake-vis", name: "Slave Lake VIS", place: "Slave Lake", kind: "vis", lat: 55.25876, lng: -114.7482, road: null },
  { id: "spruce-grove-mis", name: "Spruce Grove MIS", place: "Spruce Grove", kind: "mis", lat: 53.57395, lng: -113.76473, road: null },
  { id: "strathmore-vis", name: "Strathmore VIS", place: "Strathmore", kind: "vis", lat: 51.03686, lng: -113.61927, road: "Hwy 1" },
  { id: "trochu-mis", name: "Trochu MIS", place: "Trochu", kind: "mis", lat: 51.79356, lng: -113.24489, road: null },
  { id: "two-hills-mis", name: "Two Hills MIS", place: "Two Hills", kind: "mis", lat: 53.71491, lng: -111.70381, road: "Hwy 36" },
  { id: "vermilion-vis", name: "Vermilion VIS", place: "Vermilion", kind: "vis", lat: 53.34457, lng: -110.74933, road: null },
  { id: "wainwright-mis", name: "Wainwright MIS", place: "Wainwright", kind: "mis", lat: 52.84363, lng: -110.7949, road: "Hwy 14" },
  { id: "whitecourt-vis", name: "Whitecourt VIS", place: "Whitecourt", kind: "vis", lat: 54.17518, lng: -115.75328, road: "Hwy 43" },
] as const satisfies readonly Scale[];

export type ScaleId = (typeof SCALES)[number]["id"];

export const SCALE_IDS = SCALES.map((s) => s.id) as [ScaleId, ...ScaleId[]];

const byId = new Map<string, Scale>(SCALES.map((s) => [s.id, s]));

export function getScale(id: string): Scale | undefined {
  return byId.get(id);
}

export function isScaleId(id: string): id is ScaleId {
  return byId.has(id);
}

export const SCALE_KIND_LABELS: Record<ScaleKind, string> = {
  vis: "Staffed inspection station",
  mis: "Unstaffed scale site",
};

/** "Airdrie VIS" → "Airdrie scale (Hwy 2)". */
export function scaleTitle(scale: Scale): string {
  return `${scale.place} scale${scale.road ? ` (${scale.road})` : ""}`;
}

/** Every name a post might use for a scale: the place and its aliases. */
export function scaleSearchNames(scale: Scale): string[] {
  return [scale.place, ...(scale.aliases ?? [])];
}

/** Faster than this between two scales and it can't have been one person who was at both. */
export const MAX_DRIVING_KMH = 130;
/** A report this long after the last one can be from anywhere: no Alberta drive between scales takes longer. */
export const SCALE_SWITCH_WINDOW_MS = 12 * 60 * 60 * 1000;

/**
 * Whether one person could have been at `from` and then at `to`, `elapsedMs`
 * apart, driving at MAX_DRIVING_KMH in a straight line. Reporting the same
 * scale again is always possible.
 */
export function couldReachScale(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  elapsedMs: number,
): boolean {
  if (elapsedMs >= SCALE_SWITCH_WINDOW_MS) return true;
  const meters = distanceMeters(from, to);
  if (meters === 0) return true;
  const maxMeters = (MAX_DRIVING_KMH * 1000 * Math.max(0, elapsedMs)) / (60 * 60 * 1000);
  return meters <= maxMeters;
}

/**
 * A sighting reported this close to a scale is the scale itself being open,
 * not a separate spot. Tight enough that a pull-out down the highway still
 * counts as its own sighting.
 */
export const SIGHTING_AT_SCALE_M = 300;

/**
 * The scale a reported spot is at: the nearest one within SIGHTING_AT_SCALE_M
 * of its official coordinates or of where visitors adjusted it to, else
 * undefined. `adjusted` maps scale id to its adjusted position.
 */
export function scaleAtSpot(
  spot: { lat: number; lng: number },
  adjusted: ReadonlyMap<string, { lat: number; lng: number }> = new Map(),
): Scale | undefined {
  let best: { scale: Scale; meters: number } | undefined;
  for (const scale of SCALES) {
    const moved = adjusted.get(scale.id);
    const meters = Math.min(distanceMeters(spot, scale), moved ? distanceMeters(spot, moved) : Infinity);
    if (meters <= SIGHTING_AT_SCALE_M && (!best || meters < best.meters)) best = { scale, meters };
  }
  return best?.scale;
}
