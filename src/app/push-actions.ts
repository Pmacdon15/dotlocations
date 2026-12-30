"use server";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { clientHash } from "@/lib/client-hash";
import { isInAlberta } from "@/lib/geo";
import {
  deletePushSubscriptionByEndpoint,
  getPushSubscriptionByEndpoint,
  isPushServerConfigured,
  sendTestPushNotification,
  upsertPushSubscription,
} from "@/lib/push";
import {
  isKnownPushService,
  isValidPushEndpoint,
  MAX_PUSH_RADIUS_KM,
  MIN_PUSH_RADIUS_KM,
  type PushSubscriptionSummary,
} from "@/lib/push-config";

export type PushActionResult<T = undefined> =
  | ({ ok: true; message: string } & (T extends undefined ? Record<never, never> : { data: T }))
  | { ok: false; error: string };

const subscribeSchema = z.object({
  endpoint: z.string().min(1).max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
  lat: z.number().finite(),
  lng: z.number().finite(),
  label: z.string().trim().max(120).nullable().optional(),
  radiusKm: z.number().finite().min(MIN_PUSH_RADIUS_KM).max(MAX_PUSH_RADIUS_KM),
  notifyScales: z.boolean().default(false),
});

const endpointSchema = z.string().min(1).max(2048);

const GENERIC_ERROR = "Something went wrong saving your alert settings. Please try again in a minute.";

export async function savePushSubscription(
  input: z.input<typeof subscribeSchema>,
): Promise<PushActionResult<PushSubscriptionSummary>> {
  try {
    if (!isPushServerConfigured()) {
      return { ok: false, error: "Push notifications aren't switched on yet." };
    }
    const parsed = subscribeSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Those alert settings didn't look right." };
    }
    const data = parsed.data;
    if (!isKnownPushService(data.endpoint)) {
      return { ok: false, error: "Unsupported browser push endpoint." };
    }
    if (!isInAlberta(data.lat, data.lng)) {
      return { ok: false, error: "Pick an alert location inside Alberta." };
    }

    const hash = await clientHash();
    const saved = await upsertPushSubscription({
      endpoint: data.endpoint,
      p256dh: data.keys.p256dh,
      auth: data.keys.auth,
      lat: data.lat,
      lng: data.lng,
      label: data.label ?? null,
      radiusKm: data.radiusKm,
      notifyScales: data.notifyScales,
      clientHash: hash,
    });

    return {
      ok: true,
      message: `Alerts saved for a ${saved.radiusKm} km radius${saved.label ? ` around ${saved.label}` : ""}.`,
      data: saved,
    };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[push-action] savePushSubscription failed", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

export async function getPushSubscriptionStatus(endpoint: string): Promise<PushSubscriptionSummary | null> {
  try {
    const parsed = endpointSchema.safeParse(endpoint);
    if (!parsed.success || !isValidPushEndpoint(parsed.data)) return null;
    return await getPushSubscriptionByEndpoint(parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[push-action] getPushSubscriptionStatus failed", error);
    return null;
  }
}

export async function removePushSubscription(endpoint: string): Promise<PushActionResult> {
  try {
    const parsed = endpointSchema.safeParse(endpoint);
    if (!parsed.success || !isValidPushEndpoint(parsed.data)) {
      return { ok: false, error: "Unknown push subscription." };
    }
    await deletePushSubscriptionByEndpoint(parsed.data);
    return { ok: true, message: "Push alerts turned off for this device." };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[push-action] removePushSubscription failed", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

export async function sendTestPush(endpoint: string): Promise<PushActionResult> {
  try {
    const parsed = endpointSchema.safeParse(endpoint);
    if (!parsed.success || !isKnownPushService(parsed.data)) {
      return { ok: false, error: "Unknown push subscription." };
    }
    const res = await sendTestPushNotification(parsed.data);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, message: "Test alert sent — you should see it in a few seconds." };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[push-action] sendTestPush failed", error);
    return { ok: false, error: "Couldn't send a test alert right now." };
  }
}
