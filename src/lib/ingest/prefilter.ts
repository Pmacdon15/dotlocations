import type { Source } from "@/lib/ingest/sources";
import { SCALES, scaleSearchNames } from "@/lib/scales";

/**
 * Free, deterministic first pass: skip posts that don't mention a relevant
 * Alberta road, location, or (for general feeds) DOT enforcement term. Only
 * posts that pass go to the AI parser.
 */
const HIGHWAY_AND_STREET_PATTERNS = [
  /\b(hwy|hiway|highway|hw)\s*#?\s*\d{1,3}[a-z]?\b/i,
  /\b(north|south|east|west)\s?bound\b/i,
  /\b(nb|sb|eb|wb)\b/i,
  /\b\d{1,3}(st|nd|rd|th)?\s+(st|ave|street|avenue|trail|tr|rd|road|dr|drive|blvd)\b/i,
];

const ALBERTA_NAMED_ROADS =
  /\b(qe\s?(2|ii)|deerfoot|stoney|glenmore|crowchild|macleod|sarcee|yellowhead|henday|whitemud|ring\s?road|trans[\s-]?canada|gaetz|sherwood|baseline)\b/i;

const ALBERTA_PLACES =
  /\b(alberta|yyc|yeg|calgary|edmonton|red\s?deer|lethbridge|medicine\s?hat|grande\s?prairie|airdrie|leduc|nisku|okotoks|cochrane|camrose|brooks|lloydminster|fort\s?mac(murray)?|high\s?river|olds|didsbury|innisfail|lacombe|ponoka|wetaskiwin|st\.?\s?albert|sherwood\s?park|spruce\s?grove|stony\s?plain|acheson|strathmore|canmore|banff|hinton|edson|whitecourt|athabasca|vegreville|vermilion|wainwright|drumheller|crossfield|carstairs|sundre|rocky\s?mountain\s?house|taber|claresholm|fort\s?macleod|pincher\s?creek|cardston|coaldale|bonnyville|cold\s?lake|slave\s?lake|peace\s?river|high\s?level|valleyview|beaumont|devon|morinville|gibbons|redwater|fort\s?saskatchewan|balzac|chestermere|blackfalds|sylvan\s?lake|penhold|bowden|nanton|vulcan)\b/i;

/** Towns the fixed weigh scales are named after (Coutts, Burmis, Balzac…). */
const SCALE_PLACES = new RegExp(
  `\\b(${[...new Set(SCALES.flatMap(scaleSearchNames))]
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s?"))
    .join("|")})\\b`,
  "i",
);

const DOT_ENFORCEMENT_PATTERN =
  /\b(dot|cvse|check\s?stops?|sting|blitz|scales?|weigh\s?stations?|weigh\s?scales?|commercial\s+vehicle|cves|inspections?|sheriffs?|pulling\s+(over|in|trucks))\b/i;

const ROAD_PATTERNS = [
  ...HIGHWAY_AND_STREET_PATTERNS,
  ALBERTA_NAMED_ROADS,
  DOT_ENFORCEMENT_PATTERN,
  ALBERTA_PLACES,
  SCALE_PLACES,
];

export function mentionsAlbertaRoad(text: string | null | undefined): boolean {
  if (!text) return false;
  return ROAD_PATTERNS.some((p) => p.test(text));
}

export function mentionsDotEnforcement(text: string | null | undefined): boolean {
  if (!text) return false;
  return DOT_ENFORCEMENT_PATTERN.test(text);
}

export function mentionsAlbertaPlace(text: string | null | undefined): boolean {
  if (!text) return false;
  return ALBERTA_PLACES.test(text) || ALBERTA_NAMED_ROADS.test(text) || SCALE_PLACES.test(text);
}

export function mentionsRoadOrLocation(text: string | null | undefined): boolean {
  if (!text) return false;
  return (
    HIGHWAY_AND_STREET_PATTERNS.some((p) => p.test(text)) ||
    ALBERTA_NAMED_ROADS.test(text) ||
    ALBERTA_PLACES.test(text) ||
    SCALE_PLACES.test(text)
  );
}

/**
 * Source-aware prefilter:
 * - Dedicated Alberta DOT groups (where posts often only name a highway/exit)
 *   use the broad `mentionsAlbertaRoad` check.
 * - General local feeds (city subreddits, traffic hashtags, Q&A group) must
 *   mention both a DOT/enforcement keyword and a road or place.
 * - Global feeds (r/Truckers, global X/Threads/TikTok/Bluesky search) must
 *   also mention an Alberta place or named Alberta road.
 */
export function shouldParsePost(
  text: string | null | undefined,
  source: Pick<Source, "dedicatedSightingsFeed" | "requireAlbertaContext">,
): boolean {
  if (!text) return false;
  if (source.dedicatedSightingsFeed) return mentionsAlbertaRoad(text);
  if (!mentionsDotEnforcement(text)) return false;
  if (source.requireAlbertaContext) return mentionsAlbertaPlace(text);
  return mentionsRoadOrLocation(text);
}
