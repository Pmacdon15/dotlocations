import { distanceMeters } from "@/lib/geo";
import { SCALES, type Scale } from "@/lib/scales";
import { buildPageMetadata } from "@/lib/site";

export type RegionSlug =
  | "calgary"
  | "edmonton"
  | "red-deer"
  | "grande-prairie"
  | "lethbridge"
  | "fort-mcmurray"
  | "medicine-hat";

export type RegionConfig = {
  slug: RegionSlug;
  name: string;
  areaLabel: string;
  title: string;
  h1: string;
  description: string;
  intro: string;
  highways: readonly string[];
  keywords: readonly string[];
  lat: number;
  lng: number;
  zoom: number;
  /** Radius in km used to list nearby fixed Alberta weigh scales on the page. */
  scaleRadiusKm: number;
};

export const REGIONS: readonly RegionConfig[] = [
  {
    slug: "calgary",
    name: "Calgary",
    areaLabel: "Calgary, Balzac & Airdrie",
    title: "Calgary DOT Locations & Weigh Scales",
    h1: "Calgary Alberta DOT Locations",
    description:
      "Live map of Calgary Alberta DOT and CVSE check locations, Balzac (Airdrie VIS) and Strathmore weigh scale status, and Highway 2 (QE2) / Highway 1 roadside sightings.",
    intro:
      "Track live DOT and Commercial Vehicle Enforcement (CVSE) sightings around Calgary, Airdrie, Balzac, Okotoks, Cochrane, and Strathmore — including staffed inspection stations and mobile scale pull-outs along QE2 and the Trans-Canada Highway.",
    highways: ["Highway 2 (QE2)", "Highway 1 (Trans-Canada)", "Stoney Trail (Hwy 201)", "Highway 2A", "Highway 22"],
    keywords: [
      "Calgary DOT locations",
      "Alberta DOT locations Calgary",
      "Balzac weigh scale open",
      "Airdrie VIS status",
      "Strathmore weigh scale",
      "QE2 DOT checks Calgary",
      "Calgary CVSE sightings",
    ],
    lat: 51.0447,
    lng: -114.0719,
    zoom: 10,
    scaleRadiusKm: 65,
  },
  {
    slug: "edmonton",
    name: "Edmonton",
    areaLabel: "Edmonton, Leduc & Nisku",
    title: "Edmonton DOT Locations & Weigh Scales",
    h1: "Edmonton Alberta DOT Locations",
    description:
      "Live map of Edmonton Alberta DOT and CVSE check locations, Leduc VIS and Ardrossan weigh scale status, and Yellowhead (Hwy 16), QE2, and Anthony Henday sightings.",
    intro:
      "Follow real-time Alberta DOT and CVSE check locations across Greater Edmonton, Nisku, Leduc, Sherwood Park, Spruce Grove, and St. Albert — with live open/closed reports for Leduc VIS, Ardrossan VIS, and nearby mobile inspection sites.",
    highways: ["Highway 2 (QE2)", "Highway 16 (Yellowhead)", "Anthony Henday (Hwy 216)", "Highway 14", "Highway 28"],
    keywords: [
      "Edmonton DOT locations",
      "Alberta DOT locations Edmonton",
      "Leduc weigh scale open",
      "Ardrossan VIS status",
      "Spruce Grove scales",
      "Yellowhead DOT checks",
      "Edmonton CVSE sightings",
    ],
    lat: 53.5461,
    lng: -113.4938,
    zoom: 10,
    scaleRadiusKm: 75,
  },
  {
    slug: "red-deer",
    name: "Red Deer",
    areaLabel: "Red Deer & Central Alberta QE2",
    title: "Red Deer & QE2 DOT Locations",
    h1: "Red Deer & QE2 Alberta DOT Locations",
    description:
      "Live map of Red Deer and Central Alberta DOT / CVSE check locations along Highway 2 (QE2), Highway 11, and Highway 2A with real-time sightings and scale status.",
    intro:
      "Monitor live Alberta DOT check stops and portable scale setups around Red Deer, Gasoline Alley, Blackfalds, Lacombe, Innisfail, and Sylvan Lake along the busy QE2 corridor.",
    highways: ["Highway 2 (QE2)", "Highway 11 (David Thompson Hwy)", "Highway 2A", "Highway 595"],
    keywords: [
      "Red Deer DOT locations",
      "QE2 DOT checks",
      "Highway 2 DOT Alberta",
      "Red Deer weigh scale",
      "Central Alberta CVSE checks",
      "Gasoline Alley DOT",
    ],
    lat: 52.2681,
    lng: -113.8112,
    zoom: 10,
    scaleRadiusKm: 85,
  },
  {
    slug: "grande-prairie",
    name: "Grande Prairie",
    areaLabel: "Grande Prairie & Peace Country",
    title: "Grande Prairie DOT Locations & Scales",
    h1: "Grande Prairie Alberta DOT Locations",
    description:
      "Live map of Grande Prairie and Peace Country Alberta DOT / CVSE sightings, Demmitt VIS and Grande Prairie scale status, and Highway 43, Highway 2, and Highway 40 checks.",
    intro:
      "Check community-reported DOT and Sheriff Highway Patrol inspection spots across Grande Prairie, Clairmont, Sexsmith, Valleyview, Beaverlodge, and Peace River along Highways 43, 2, 40, and 49.",
    highways: ["Highway 43", "Highway 2", "Highway 40", "Highway 49", "Highway 35"],
    keywords: [
      "Grande Prairie DOT locations",
      "Highway 43 DOT checks",
      "Demmitt weigh scale open",
      "Grande Prairie weigh scales",
      "Peace Country CVSE sightings",
    ],
    lat: 55.1707,
    lng: -118.7886,
    zoom: 9,
    scaleRadiusKm: 150,
  },
  {
    slug: "lethbridge",
    name: "Lethbridge",
    areaLabel: "Lethbridge & Southern Alberta",
    title: "Lethbridge DOT Locations & Weigh Scales",
    h1: "Lethbridge & Southern Alberta DOT Locations",
    description:
      "Live map of Lethbridge and Southern Alberta DOT / CVSE check locations, Coutts VIS and Burmis weigh scale status, and Highway 3, Highway 4, and Highway 2 sightings.",
    intro:
      "View live Southern Alberta DOT and CVSE locations around Lethbridge, Coaldale, Taber, Fort Macleod, Claresholm, and the Coutts border corridor on Highways 3, 4, and 2.",
    highways: ["Highway 3 (Crowsnest Hwy)", "Highway 4", "Highway 2", "Highway 5"],
    keywords: [
      "Lethbridge DOT locations",
      "Southern Alberta DOT sightings",
      "Coutts weigh scale open",
      "Burmis VIS status",
      "Highway 3 DOT Alberta",
      "Claresholm scale",
    ],
    lat: 49.6956,
    lng: -112.8451,
    zoom: 9,
    scaleRadiusKm: 110,
  },
  {
    slug: "fort-mcmurray",
    name: "Fort McMurray",
    areaLabel: "Fort McMurray & Highway 63",
    title: "Fort McMurray & Highway 63 DOT Locations",
    h1: "Fort McMurray & Highway 63 Alberta DOT Locations",
    description:
      "Live map of Fort McMurray and Highway 63 / 881 Alberta DOT and CVSE check locations, Fort McMurray VIS and Atmore weigh scale status, and real-time sightings.",
    intro:
      "Stay updated on Alberta DOT and Commercial Vehicle Enforcement checks along Highway 63 and Highway 881 between Edmonton, Grassland, Wandering River, Anzac, and Fort McMurray.",
    highways: ["Highway 63", "Highway 881", "Highway 55"],
    keywords: [
      "Fort McMurray DOT locations",
      "Highway 63 DOT checks",
      "Highway 881 DOT checks",
      "Fort McMurray weigh scale",
      "Atmore VIS status",
      "Radway weigh scale",
    ],
    lat: 56.7267,
    lng: -111.379,
    zoom: 8,
    scaleRadiusKm: 250,
  },
  {
    slug: "medicine-hat",
    name: "Medicine Hat",
    areaLabel: "Medicine Hat & Trans-Canada East",
    title: "Medicine Hat DOT Locations & Weigh Scales",
    h1: "Medicine Hat Alberta DOT Locations",
    description:
      "Live map of Medicine Hat and Southeastern Alberta DOT / CVSE check locations, Dunmore VIS weigh scale status, and Highway 1 (Trans-Canada) and Highway 3 sightings.",
    intro:
      "Check real-time DOT sightings and weigh scale status around Medicine Hat, Redcliff, Dunmore, and Brooks along Highway 1 (Trans-Canada) and Highway 3.",
    highways: ["Highway 1 (Trans-Canada)", "Highway 3", "Highway 41"],
    keywords: [
      "Medicine Hat DOT locations",
      "Dunmore weigh scale open",
      "Dunmore VIS status",
      "Highway 1 DOT Alberta",
      "Trans-Canada weigh scales Alberta",
    ],
    lat: 50.0405,
    lng: -110.6764,
    zoom: 10,
    scaleRadiusKm: 80,
  },
] as const;

const regionBySlug = new Map<RegionSlug, RegionConfig>(REGIONS.map((r) => [r.slug, r]));

export function getRegion(slug: RegionSlug): RegionConfig {
  const region = regionBySlug.get(slug);
  if (!region) throw new Error(`Unknown region: ${slug}`);
  return region;
}

export function regionPath(slug: RegionSlug): `/locations/${RegionSlug}` {
  return `/locations/${slug}`;
}

export function buildRegionMetadata(slug: RegionSlug) {
  const region = getRegion(slug);
  return buildPageMetadata({
    title: region.title,
    description: region.description,
    path: regionPath(slug),
    keywords: [...region.keywords],
  });
}

export function nearbyScalesForRegion(region: RegionConfig): Array<Scale & { distanceKm: number }> {
  const maxMeters = region.scaleRadiusKm * 1000;
  return SCALES.map((scale) => ({
    ...scale,
    distanceKm: Math.round(distanceMeters(region, scale) / 1000),
  }))
    .filter((scale) => scale.distanceKm * 1000 <= maxMeters)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
