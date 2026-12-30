import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { PARSE_MODEL } from "@/lib/ingest/parse-post";

/** Photos judged in one call; one post rarely has more. */
export const JUDGE_BATCH = 8;

export const judgementSchema = z.object({
  photos: z
    .array(
      z.object({
        index: z.number().int().describe("The photo's number, from 0, in the order given."),
        scene: z
          .boolean()
          .describe(
            "True when it is a real photo of the roadside scene: a check stop, enforcement vehicle, scale, highway or traffic. False for memes, selfies, screenshots, maps, logos and other pictures.",
          ),
      }),
    )
    .describe("One entry per photo."),
});

let client: Anthropic | null = null;

/**
 * Asks the small model which photos actually show the roadside scene, so
 * those can be shown first. Claude fetches the photos from their links. A
 * batch that fails (often one link that has already stopped working) is tried
 * one photo at a time; a photo that still can't be judged stays null.
 */
export async function judgeSceneImages(urls: string[]): Promise<(boolean | null)[]> {
  const result: (boolean | null)[] = urls.map(() => null);
  for (let start = 0; start < urls.length; start += JUDGE_BATCH) {
    const batch = urls.slice(start, start + JUDGE_BATCH);
    try {
      const judged = await judgeBatch(batch);
      judged.forEach((scene, i) => {
        result[start + i] = scene;
      });
    } catch (err) {
      console.warn(`[photos] judging ${batch.length} photos failed, trying one at a time`, err);
      for (let i = 0; i < batch.length; i++) {
        try {
          result[start + i] = (await judgeBatch([batch[i]]))[0];
        } catch {
          // Unreachable or unreadable photo: leave it unjudged.
        }
      }
    }
  }
  return result;
}

async function judgeBatch(urls: string[]): Promise<(boolean | null)[]> {
  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY
  const response = await client.messages.parse({
    model: PARSE_MODEL,
    max_tokens: 2048,
    output_config: { effort: "low", format: zodOutputFormat(judgementSchema) },
    system:
      "You sort photos attached to Alberta, Canada social media posts and comments about DOT / CVSE " +
      "(commercial vehicle enforcement) check stops. Say which ones are real photos of the roadside " +
      "scene and which are anything else.",
    messages: [
      {
        role: "user",
        content: [
          ...urls.flatMap((url, index) => [
            { type: "text" as const, text: `Photo ${index}:` },
            { type: "image" as const, source: { type: "url" as const, url } },
          ]),
          { type: "text" as const, text: `Judge all ${urls.length} photos.` },
        ],
      },
    ],
  });
  return toJudgements(response.parsed_output ?? null, urls.length);
}

/** Lines the model's answer up with the photos; anything it skipped or numbered wrongly stays null. */
export function toJudgements(output: z.infer<typeof judgementSchema> | null, count: number): (boolean | null)[] {
  const out: (boolean | null)[] = Array.from({ length: count }, () => null);
  for (const p of output?.photos ?? []) {
    if (Number.isInteger(p.index) && p.index >= 0 && p.index < count) out[p.index] = p.scene;
  }
  return out;
}
