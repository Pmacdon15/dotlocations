/**
 * Free, deterministic first pass: skip posts that don't mention any Alberta
 * road, highway, direction or town. Only posts that pass go to the AI parser.
 */
const ROAD_PATTERNS = [
  /\b(hwy|hiway|highway|hw)\s*#?\s*\d{1,3}[a-z]?\b/i,
  /\b(qe\s?(2|ii)|deerfoot|stoney|glenmore|crowchild|macleod|sarcee|yellowhead|henday|whitemud|ring\s?road|trans[\s-]?canada|gaetz|yellowhead|sherwood|baseline)\b/i,
  /\b(north|south|east|west)\s?bound\b/i,
  /\b(nb|sb|eb|wb)\b/i,
  /\b\d{1,3}(st|nd|rd|th)?\s+(st|ave|street|avenue|trail|tr|rd|road|dr|drive|blvd)\b/i,
  /\b(dot|cvse|scales?|weigh\s?station|inspection|pulling\s+(over|in))\b/i,
  /\b(calgary|edmonton|red\s?deer|lethbridge|medicine\s?hat|grande\s?prairie|airdrie|leduc|nisku|okotoks|cochrane|camrose|brooks|lloydminster|fort\s?mac(murray)?|high\s?river|olds|didsbury|innisfail|lacombe|ponoka|wetaskiwin|st\.?\s?albert|sherwood\s?park|spruce\s?grove|stony\s?plain|acheson|strathmore|canmore|banff|hinton|edson|whitecourt|athabasca|vegreville|vermilion|wainwright|drumheller|crossfield|carstairs|sundre|rocky\s?mountain\s?house|taber|claresholm|fort\s?macleod|pincher\s?creek|cardston|coaldale|bonnyville|cold\s?lake|slave\s?lake|peace\s?river|high\s?level|valleyview|beaumont|devon|morinville|gibbons|redwater|fort\s?saskatchewan|balzac|chestermere|blackfalds|sylvan\s?lake|penhold|bowden|nanton|vulcan)\b/i,
];

export function mentionsAlbertaRoad(text: string | null | undefined): boolean {
  if (!text) return false;
  return ROAD_PATTERNS.some((p) => p.test(text));
}
