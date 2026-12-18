"use server";

import { updateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getScaleReports, SCALES_TAG } from "@/dal/scales";
import { SIGHTINGS_TAG } from "@/dal/sightings";
import { clientHash } from "@/lib/client-hash";
import { DIRECTIONS, isInAlberta } from "@/lib/geo";
import { notifyScaleOpenSubscribers, notifySightingSubscribers } from "@/lib/push";
import { recordScaleReport } from "@/lib/record-scale-report";
import { confirmSighting, markNotThere, recentReportCount, recordSighting } from "@/lib/record-sighting";
import { SCALE_STATUSES, type ScaleStatus } from "@/lib/scale-status";
import { getScale, type Scale, scaleAtSpot, scaleTitle } from "@/lib/scales";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

/** Max reports + confirmations per person (by hashed IP) in the window. */
const RATE_LIMIT = { count: 6, minutes: 10 };

async function checkRateLimit(hash: string): Promise<string | null> {
  const recent = await recentReportCount(hash, RATE_LIMIT.minutes);
  return recent >= RATE_LIMIT.count ? "You've sent a lot of reports in the last few minutes. Try again shortly." : null;
}

const reportSchema = z.object({
  lat: z.number().finite(),
  lng: z.number().finite(),
  direction: z.enum(DIRECTIONS).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});

const SAVE_FAILED: ActionResult = {
  ok: false,
  error: "Something went wrong on our end and your report wasn't saved. Please try again in a minute.",
};

/** Turns an unexpected failure (usually the database) into a friendly error instead of a crash. */
async function safely(label: string, run: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    console.error(`[action] ${label} failed`, error);
    return SAVE_FAILED;
  }
}

export async function reportSighting(input: z.input<typeof reportSchema>): Promise<ActionResult> {
  return safely("reportSighting", () => reportSightingUnsafe(input));
}

async function reportSightingUnsafe(input: z.input<typeof reportSchema>): Promise<ActionResult> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That report didn't look right." };
  const { lat, lng, direction, note } = parsed.data;
  if (!isInAlberta(lat, lng)) return { ok: false, error: "Pick a spot inside Alberta." };

  const hash = await clientHash();
  const limited = await checkRateLimit(hash);
  if (limited) return { ok: false, error: limited };

  // A report at a scale means the scale is open: mark it open (the green
  // square) instead of dropping a separate red sighting on top of it.
  const scale = await scaleAt(lat, lng);
  if (scale) {
    return markScaleStatus(
      scale,
      "open",
      hash,
      `That's the ${scaleTitle(scale)}, so it's marked open for the next 3 hours.`,
    );
  }

  const { sightingId, merged } = await recordSighting({
    lat,
    lng,
    direction: direction ?? null,
    label: note || null,
    note: note || null,
    source: "manual",
    clientHash: hash,
  });

  after(async () => {
    try {
      await notifySightingSubscribers({
        id: sightingId,
        lat,
        lng,
        label: note || null,
        direction: direction ?? null,
        source: "manual",
      });
    } catch (error) {
      console.warn(`[action] sighting push failed for ${sightingId}`, error);
    }
  });

  updateTag(SIGHTINGS_TAG);
  return {
    ok: true,
    message: merged
      ? "Thanks — that matched a nearby sighting, so its timer restarted."
      : "Thanks — your sighting is on the map.",
  };
}

export async function confirmStillThere(sightingId: string): Promise<ActionResult> {
  return safely("confirmStillThere", () => confirmStillThereUnsafe(sightingId));
}

async function confirmStillThereUnsafe(sightingId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(sightingId).success) return { ok: false, error: "Unknown sighting." };

  const hash = await clientHash();
  const limited = await checkRateLimit(hash);
  if (limited) return { ok: false, error: limited };

  const ok = await confirmSighting({ sightingId, clientHash: hash });
  if (!ok) return { ok: false, error: "That sighting has already timed out." };

  updateTag(SIGHTINGS_TAG);
  return { ok: true, message: "Confirmed — timer restarted." };
}

export async function reportNotThere(sightingId: string): Promise<ActionResult> {
  return safely("reportNotThere", () => reportNotThereUnsafe(sightingId));
}

async function reportNotThereUnsafe(sightingId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(sightingId).success) return { ok: false, error: "Unknown sighting." };

  const hash = await clientHash();
  const limited = await checkRateLimit(hash);
  if (limited) return { ok: false, error: limited };

  const outcome = await markNotThere({ sightingId, clientHash: hash });
  if (outcome.status === "not_found") return { ok: false, error: "That sighting has already timed out." };
  if (outcome.status === "already_voted") return { ok: true, message: "You've already said that one is gone. Thanks!" };

  updateTag(SIGHTINGS_TAG);
  return { ok: true, message: 'Thanks. It\'s greyed out now. If someone taps "Still there", it turns red again.' };
}

const scaleReportSchema = z.object({
  scaleId: z.string().max(80),
  status: z.enum(SCALE_STATUSES),
});

export async function reportScaleStatus(input: z.input<typeof scaleReportSchema>): Promise<ActionResult> {
  return safely("reportScaleStatus", () => reportScaleStatusUnsafe(input));
}

async function reportScaleStatusUnsafe(input: z.input<typeof scaleReportSchema>): Promise<ActionResult> {
  const parsed = scaleReportSchema.safeParse(input);
  const scale = parsed.success ? getScale(parsed.data.scaleId) : undefined;
  if (!parsed.success || !scale) return { ok: false, error: "Unknown scale." };
  const { status } = parsed.data;

  const hash = await clientHash();
  const limited = await checkRateLimit(hash);
  if (limited) return { ok: false, error: limited };

  return markScaleStatus(scale, status, hash);
}

/** The scale a reported spot is at, counting where visitors adjusted scales to. */
async function scaleAt(lat: number, lng: number): Promise<Scale | undefined> {
  const adjusted = new Map<string, { lat: number; lng: number }>();
  try {
    for (const r of await getScaleReports()) if (r.position) adjusted.set(r.scaleId, r.position);
  } catch (error) {
    // Without the adjusted spots, the official ones still catch most reports.
    console.warn("[action] couldn't load adjusted scale positions", error);
  }
  return scaleAtSpot({ lat, lng }, adjusted);
}

/** Records a scale as open or closed for a rate-limited visitor and tells subscribers it opened. */
async function markScaleStatus(
  scale: Scale,
  status: ScaleStatus,
  hash: string,
  recordedMessage = `Thanks. ${scaleTitle(scale)} is marked ${status} for the next 3 hours.`,
): Promise<ActionResult> {
  const outcome = await recordScaleReport({
    scaleId: scale.id,
    status,
    source: "manual",
    clientHash: hash,
  });
  if (outcome.status === "repeat") return { ok: true, message: `You've already said that. Thanks!` };
  if (outcome.status === "too_far") {
    const other = getScale(outcome.otherScaleId);
    return {
      ok: false,
      error: `You reported ${other ? `the ${scaleTitle(other)}` : "another scale"} too recently to have driven here since, so this one wasn't counted. Report a scale when you're at it.`,
    };
  }

  if (status === "open") {
    after(async () => {
      try {
        await notifyScaleOpenSubscribers({
          id: scale.id,
          title: scaleTitle(scale),
          lat: scale.lat,
          lng: scale.lng,
          source: "manual",
        });
      } catch (error) {
        console.warn(`[action] scale push failed for ${scale.id}`, error);
      }
    });
  }

  updateTag(SCALES_TAG);
  return { ok: true, message: recordedMessage };
}
