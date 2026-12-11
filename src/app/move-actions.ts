"use server";

import { updateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/app/actions";
import { SCALES_TAG } from "@/dal/scales";
import { SIGHTINGS_TAG } from "@/dal/sightings";
import { authEnabled } from "@/lib/auth-config";
import { clientHash } from "@/lib/client-hash";
import { moveScale } from "@/lib/move-scale";
import { moveSighting } from "@/lib/move-sighting";

const moveSchema = z.object({
  sightingId: z.uuid(),
  lat: z.number().finite(),
  lng: z.number().finite(),
});

async function currentUserId(): Promise<string | null> {
  if (!authEnabled) return null;
  const { auth } = await import("@clerk/nextjs/server");
  const { userId } = await auth();
  return userId;
}

/** "Adjust location": moves a sighting's pin to where it really is. */
export async function adjustSightingLocation(input: z.input<typeof moveSchema>): Promise<ActionResult> {
  try {
    const parsed = moveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "That location didn't look right." };

    const result = await moveSighting({
      ...parsed.data,
      userId: await currentUserId(),
      clientHash: await clientHash(),
    });
    if (!result.ok) return result;

    updateTag(SIGHTINGS_TAG);
    return { ok: true, message: "Thanks — the pin has been moved." };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[action] adjustSightingLocation failed", error);
    return {
      ok: false,
      error: "Something went wrong on our end and the pin wasn't moved. Please try again in a minute.",
    };
  }
}

const scaleMoveSchema = z.object({
  scaleId: z.string().max(80),
  lat: z.number().finite(),
  lng: z.number().finite(),
});

/** "Adjust location" for a weigh scale whose icon is in the wrong spot. */
export async function adjustScaleLocation(input: z.input<typeof scaleMoveSchema>): Promise<ActionResult> {
  try {
    const parsed = scaleMoveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "That location didn't look right." };

    const result = await moveScale({
      ...parsed.data,
      userId: await currentUserId(),
      clientHash: await clientHash(),
    });
    if (!result.ok) return result;

    updateTag(SCALES_TAG);
    return { ok: true, message: "Thanks — the scale has been moved." };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[action] adjustScaleLocation failed", error);
    return {
      ok: false,
      error: "Something went wrong on our end and the scale wasn't moved. Please try again in a minute.",
    };
  }
}
