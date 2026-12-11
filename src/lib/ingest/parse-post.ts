import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { SCALE_STATUSES } from "@/lib/scale-status";
import { SCALE_IDS, SCALES, scaleSearchNames } from "@/lib/scales";

/**
 * Small-model parse of one social post into structured fields, called
 * directly on the Claude API with ANTHROPIC_API_KEY.
 */
export const PARSE_MODEL = "claude-haiku-5-5";

export const parsedPostSchema = z.object({
  is_dot_sighting: z
    .boolean()
    .describe("True only if the post reports a current Alberta DOT / CVSE check or scale stop at a place."),
  road: z.string().nullable().describe('Road or highway, e.g. "Hwy 2", "Glenmore Trail".'),
  direction: z.enum(["NB", "SB", "EB", "WB", "Both"]).nullable(),
  nearest_cross_street_or_town: z.string().nullable(),
  relative_position: z.string().nullable().describe('Where relative to the cross street, e.g. "east of", "just past".'),
  geocode_query: z
    .string()
    .nullable()
    .describe('A short place query a geocoder can resolve, e.g. "Glenmore Trail & Stoney Trail, Calgary, Alberta".'),
  scale_id: z
    .enum(SCALE_IDS)
    .nullable()
    .describe("The fixed weigh scale the post says is open or closed, from the list in the instructions."),
  scale_status: z
    .enum(SCALE_STATUSES)
    .nullable()
    .describe("Whether that scale is open or closed now, as the post states. Null when it doesn't say."),
  confidence: z.number().min(0).max(1),
});

export type ParsedPost = z.infer<typeof parsedPostSchema>;

/** "airdrie-vis: Airdrie VIS (also Balzac), Hwy 2" for each scale. */
const SCALE_LIST = SCALES.map((s) => {
  const aliases = scaleSearchNames(s).slice(1);
  return `${s.id}: ${s.name}${aliases.length ? ` (also called ${aliases.join(", ")})` : ""}${s.road ? `, ${s.road}` : ""}`;
}).join("\n");

const SYSTEM_PROMPT =
  "You extract Alberta, Canada DOT / CVSE (commercial vehicle enforcement) sighting locations " +
  "from social media posts (Facebook, Reddit, X, Instagram, Threads, Bluesky, TikTok). " +
  "Questions, jokes, rants, old news, non-Alberta sightings, and 'all clear' posts are not " +
  "sightings. Never guess a location that the post does not state. Give confidence below 0.5 " +
  "when the place is vague.\n\n" +
  "Alberta also has fixed weigh scales (inspection stations). When a post says one of them is " +
  "open or closed (e.g. 'Balzac scales open', 'Coutts scale closed', 'Leduc scales are lit up'), " +
  "set scale_id to that scale and scale_status to open or closed. A scale being open or closed is " +
  "not a DOT sighting: set is_dot_sighting false for it, unless the post also reports a separate " +
  "roadside check somewhere else. Only use a scale_id from this list, and only when the post " +
  "clearly means that station:\n" +
  SCALE_LIST;

let client: Anthropic | null = null;

export async function parsePost(text: string, sourceContext?: string): Promise<ParsedPost> {
  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY
  const prefix = sourceContext ? `Source: ${sourceContext}\n` : "";
  const response = await client.messages.parse({
    model: PARSE_MODEL,
    max_tokens: 4096,
    // A short extraction: low effort keeps thinking (and cost) small.
    output_config: { effort: "low", format: zodOutputFormat(parsedPostSchema) },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: `${prefix}Post:\n"""\n${text.slice(0, 2000)}\n"""` }],
  });
  if (!response.parsed_output) {
    throw new Error(`Claude returned no parsed output (stop_reason: ${response.stop_reason})`);
  }
  return response.parsed_output;
}
