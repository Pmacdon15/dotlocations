import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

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
  relative_position: z
    .string()
    .nullable()
    .describe('Where relative to the cross street, e.g. "east of", "just past".'),
  geocode_query: z
    .string()
    .nullable()
    .describe(
      'A short place query a geocoder can resolve, e.g. "Glenmore Trail & Stoney Trail, Calgary, Alberta".',
    ),
  confidence: z.number().min(0).max(1),
});

export type ParsedPost = z.infer<typeof parsedPostSchema>;

let client: Anthropic | null = null;

export async function parsePost(text: string, sourceContext?: string): Promise<ParsedPost> {
  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY
  const prefix = sourceContext ? `Source: ${sourceContext}\n` : "";
  const response = await client.messages.parse({
    model: PARSE_MODEL,
    max_tokens: 4096,
    // A short extraction: low effort keeps thinking (and cost) small.
    output_config: { effort: "low", format: zodOutputFormat(parsedPostSchema) },
    system:
      "You extract Alberta, Canada DOT / CVSE (commercial vehicle enforcement) sighting locations " +
      "from social media posts (Facebook, Reddit, X, Instagram, Threads, Bluesky, TikTok). " +
      "Questions, jokes, rants, old news, non-Alberta sightings, and 'all clear' posts are not " +
      "sightings. Never guess a location that the post does not state. Give confidence below 0.5 " +
      "when the place is vague.",
    messages: [{ role: "user", content: `${prefix}Post:\n"""\n${text.slice(0, 2000)}\n"""` }],
  });
  if (!response.parsed_output) {
    throw new Error(`Claude returned no parsed output (stop_reason: ${response.stop_reason})`);
  }
  return response.parsed_output;
}
