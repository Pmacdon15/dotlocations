import { generateText, Output } from "ai";
import { z } from "zod";

/**
 * Small-model parse of one Facebook post into structured fields. Runs through
 * Vercel AI Gateway: on Vercel it authenticates with the project's OIDC token,
 * so no Anthropic API key is needed.
 */
export const PARSE_MODEL = "anthropic/claude-haiku-5.5";

export const parsedPostSchema = z.object({
  is_dot_sighting: z
    .boolean()
    .describe("True only if the post reports a current DOT / CVSE check or scale stop at a place."),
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

export async function parsePost(text: string): Promise<ParsedPost> {
  const { output } = await generateText({
    model: PARSE_MODEL,
    output: Output.object({ schema: parsedPostSchema }),
    system:
      "You extract Alberta, Canada DOT / CVSE (commercial vehicle enforcement) sighting locations " +
      "from Facebook group posts. Questions, jokes, rants, old news and 'all clear' posts are not " +
      "sightings. Never guess a location that the post does not state. Give confidence below 0.5 " +
      "when the place is vague.",
    prompt: `Post:\n"""\n${text.slice(0, 2000)}\n"""`,
  });
  return output;
}
