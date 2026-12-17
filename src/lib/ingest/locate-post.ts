import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { isInAlberta } from "@/lib/geo";
import type { Place } from "@/lib/ingest/geocode";
import type { ParsedPost } from "@/lib/ingest/parse-post";

/**
 * Places a sighting with Claude Opus instead of a geocoder. A geocoder can't
 * read "WB just before Stoney" (which side, which of two interchanges); a
 * model that knows Alberta's roads can, and says how sure it is.
 */
export const LOCATE_MODEL = "claude-opus-5-5";

export const locationSchema = z.object({
  found: z.boolean().describe("False when the post doesn't give enough to place it on a road."),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  description: z
    .string()
    .nullable()
    .describe('Where you placed it, e.g. "Glenmore Trail SW westbound, ~300 m east of the Stoney Trail interchange".'),
  ambiguous: z
    .boolean()
    .describe("True when the post fits more than one place (e.g. a road meeting another road twice)."),
  confidence: z.number().min(0).max(1),
});

export type Location = z.infer<typeof locationSchema>;

let client: Anthropic | null = null;

export async function locatePost(
  text: string,
  parsed: ParsedPost,
  sourceContext?: string,
): Promise<(Place & { confidence: number }) | null> {
  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY
  const prefix = sourceContext ? `Source: ${sourceContext}\n` : "";
  const response = await client.messages.parse({
    model: LOCATE_MODEL,
    max_tokens: 8192,
    output_config: { effort: "medium", format: zodOutputFormat(locationSchema) },
    system:
      "You place Alberta, Canada DOT / CVSE check-stop sightings from social media posts on the map. " +
      "Use your knowledge of Alberta's roads, interchanges and towns to give the latitude and " +
      "longitude of the spot on the road where the post says the stop is, taking the travel " +
      "direction into account: 'westbound just before X' is on the east side of X. The point must be " +
      "on the road the post names, not in the town it mentions: 'Hwy 16 WB Acheson' is on Highway 16 " +
      "where it passes Acheson, not in Acheson itself. If a road meets " +
      "the cross road more than once, pick the likelier spot, set ambiguous, and lower confidence. " +
      "Never invent a place the post doesn't describe.",
    messages: [
      {
        role: "user",
        content:
          `${prefix}Post:\n"""\n${text.slice(0, 2000)}\n"""\n\n` +
          `Already extracted: ${JSON.stringify({
            road: parsed.road,
            direction: parsed.direction,
            nearest_cross_street_or_town: parsed.nearest_cross_street_or_town,
            relative_position: parsed.relative_position,
          })}`,
      },
    ],
  });
  return toPlace(response.parsed_output ?? null);
}

export function toPlace(loc: Location | null): (Place & { confidence: number }) | null {
  if (!loc?.found || loc.lat == null || loc.lng == null || !isInAlberta(loc.lat, loc.lng)) return null;
  const confidence = loc.ambiguous ? Math.min(loc.confidence, 0.6) : loc.confidence;
  return {
    lat: loc.lat,
    lng: loc.lng,
    displayName: loc.description ?? "",
    precise: confidence >= 0.7,
    confidence,
  };
}
