import "server-only";
import { sendNotification } from "web-push";
import { sql } from "@/lib/db";
import {
  buildScaleOpenNotificationPayload,
  buildSightingNotificationPayload,
  clampPushRadiusKm,
  isValidPushEndpoint,
  type PushPayload,
  type PushSubscriptionSummary,
  type ScaleOpenPushInput,
  type SightingPushInput,
  scaleOpenEventKey,
  sightingEventKey,
} from "@/lib/push-config";
import { SITE_URL } from "@/lib/site";

const PUSH_CONCURRENCY = 10;
const PUSH_TTL_SECONDS = 3600;

export type PushFanoutResult = {
  matched: number;
  sent: number;
  removed: number;
  failed: number;
};

type SubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lat: number;
  lng: number;
  label: string | null;
  radius_km: number;
  notify_scales: boolean;
  enabled: boolean;
  last_notified_at: string | Date | null;
  updated_at: string | Date;
};

type SummaryRow = Omit<SubscriptionRow, "endpoint" | "p256dh" | "auth">;

function toSummary(row: SummaryRow): PushSubscriptionSummary {
  return {
    id: row.id,
    lat: row.lat,
    lng: row.lng,
    label: row.label,
    radiusKm: row.radius_km,
    notifyScales: row.notify_scales,
    enabled: row.enabled,
    lastNotifiedAt: row.last_notified_at ? new Date(row.last_notified_at).toISOString() : null,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function vapidConfig() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = process.env.VAPID_SUBJECT?.trim() || SITE_URL;
  return { publicKey, privateKey, subject };
}

/** True when both VAPID keys are configured so the server can deliver Web Push messages. */
export function isPushServerConfigured(): boolean {
  const { publicKey, privateKey } = vapidConfig();
  return Boolean(publicKey && privateKey);
}

/** True when a push service responded with HTTP 404 or 410 (subscription revoked or expired). */
export function isExpiredPushError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = (error as { statusCode?: unknown }).statusCode;
  return status === 404 || status === 410;
}

function sendOptions() {
  const { publicKey, privateKey, subject } = vapidConfig();
  return {
    TTL: PUSH_TTL_SECONDS,
    urgency: "high" as const,
    vapidDetails: { subject, publicKey, privateKey },
  };
}

export async function upsertPushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  lat: number;
  lng: number;
  label?: string | null;
  radiusKm: number;
  notifyScales: boolean;
  userId?: string | null;
  clientHash?: string | null;
}): Promise<PushSubscriptionSummary> {
  if (!isValidPushEndpoint(input.endpoint)) {
    throw new Error("Invalid push subscription endpoint");
  }
  const db = sql();
  const radiusKm = clampPushRadiusKm(input.radiusKm);
  const label = input.label?.trim() ? input.label.trim().slice(0, 120) : null;

  const [row] = (await db`
    insert into push_subscriptions
      (endpoint, p256dh, auth, user_id, client_hash, lat, lng, label, radius_km, notify_scales, enabled, updated_at)
    values
      (${input.endpoint}, ${input.p256dh}, ${input.auth}, ${input.userId ?? null}, ${input.clientHash ?? null},
       ${input.lat}, ${input.lng}, ${label}, ${radiusKm}, ${input.notifyScales}, true, now())
    on conflict (endpoint) do update set
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      user_id = coalesce(excluded.user_id, push_subscriptions.user_id),
      client_hash = coalesce(excluded.client_hash, push_subscriptions.client_hash),
      lat = excluded.lat,
      lng = excluded.lng,
      label = excluded.label,
      radius_km = excluded.radius_km,
      notify_scales = excluded.notify_scales,
      enabled = true,
      updated_at = now()
    returning id, lat, lng, label, radius_km, notify_scales, enabled, last_notified_at, updated_at
  `) as SummaryRow[];

  return toSummary(row);
}

/** Looks up the saved settings for this browser's push endpoint, linking `userId` if signed in. */
export async function getPushSubscriptionByEndpoint(
  endpoint: string,
  userId?: string | null,
): Promise<PushSubscriptionSummary | null> {
  if (!isValidPushEndpoint(endpoint)) return null;
  const db = sql();
  const rows = (await db`
    select id, lat, lng, label, radius_km, notify_scales, enabled, last_notified_at, updated_at, user_id
    from push_subscriptions
    where endpoint = ${endpoint}
    limit 1
  `) as (SummaryRow & { user_id: string | null })[];

  const row = rows[0];
  if (!row) return null;

  // If the visitor later signs in with Clerk on a device that was subscribed
  // anonymously, link it to their account so it appears on /profile.
  if (userId && !row.user_id) {
    await db`
      update push_subscriptions
      set user_id = ${userId}, updated_at = now()
      where id = ${row.id} and user_id is null
    `;
  }

  return toSummary(row);
}

export async function deletePushSubscriptionByEndpoint(endpoint: string): Promise<boolean> {
  if (!isValidPushEndpoint(endpoint)) return false;
  const rows = (await sql()`
    delete from push_subscriptions
    where endpoint = ${endpoint}
    returning id
  `) as { id: string }[];
  return rows.length > 0;
}

/** Lists all active push subscriptions linked to a signed-in Clerk user. */
export async function getUserPushSubscriptions(userId: string): Promise<PushSubscriptionSummary[]> {
  const rows = (await sql()`
    select id, lat, lng, label, radius_km, notify_scales, enabled, last_notified_at, updated_at
    from push_subscriptions
    where user_id = ${userId} and enabled = true
    order by updated_at desc
    limit 20
  `) as SummaryRow[];
  return rows.map(toSummary);
}

export async function deleteUserPushSubscriptionById(userId: string, subscriptionId: string): Promise<boolean> {
  const rows = (await sql()`
    delete from push_subscriptions
    where id = ${subscriptionId} and user_id = ${userId}
    returning id
  `) as { id: string }[];
  return rows.length > 0;
}

/**
 * Finds every enabled push subscription whose configured radius covers `(lat, lng)`
 * and that has not already been alerted for `eventKey`.
 */
export async function findSubscribersInRadius(
  lat: number,
  lng: number,
  options: { eventKey: string; requireScales?: boolean },
): Promise<SubscriptionRow[]> {
  const db = sql();
  const requireScales = options.requireScales ?? false;

  const rows = (await db`
    with candidates as (
      select
        s.id, s.endpoint, s.p256dh, s.auth, s.lat, s.lng, s.label,
        s.radius_km, s.notify_scales, s.enabled, s.last_notified_at, s.updated_at,
        2 * 6371000 * asin(least(1.0, sqrt(
          power(sin(radians(s.lat - ${lat}) / 2), 2) +
          cos(radians(${lat})) * cos(radians(s.lat)) *
          power(sin(radians(s.lng - ${lng}) / 2), 2)
        ))) as meters
      from push_subscriptions s
      where s.enabled = true
        and (${!requireScales} or s.notify_scales = true)
        and not exists (
          select 1 from push_deliveries d
          where d.subscription_id = s.id and d.event_key = ${options.eventKey}
        )
    )
    select id, endpoint, p256dh, auth, lat, lng, label, radius_km, notify_scales, enabled, last_notified_at, updated_at
    from candidates
    where meters <= radius_km * 1000
    order by meters asc
  `) as SubscriptionRow[];

  return rows;
}

async function deliverBatch(
  subscribers: SubscriptionRow[],
  eventKey: string,
  makePayload: (sub: SubscriptionRow) => PushPayload,
): Promise<PushFanoutResult> {
  const result: PushFanoutResult = { matched: subscribers.length, sent: 0, removed: 0, failed: 0 };
  if (subscribers.length === 0) return result;

  const db = sql();
  const options = sendOptions();

  for (let i = 0; i < subscribers.length; i += PUSH_CONCURRENCY) {
    const chunk = subscribers.slice(i, i + PUSH_CONCURRENCY);
    await Promise.all(
      chunk.map(async (sub) => {
        const payload = makePayload(sub);
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            JSON.stringify(payload),
            options,
          );
          result.sent++;
          await db`
            insert into push_deliveries (subscription_id, event_key)
            values (${sub.id}, ${eventKey})
            on conflict do nothing
          `;
          await db`
            update push_subscriptions
            set last_notified_at = now()
            where id = ${sub.id}
          `;
        } catch (err) {
          if (isExpiredPushError(err)) {
            result.removed++;
            await db`delete from push_subscriptions where id = ${sub.id}`.catch(() => {});
          } else {
            result.failed++;
            console.warn(`[push] delivery failed for subscription ${sub.id}`, err);
          }
        }
      }),
    );
  }

  return result;
}

/**
 * Pushes a DOT sighting alert to every enabled subscriber whose radius covers
 * the sighting and who hasn't already received an alert for this sighting.
 */
export async function notifySightingSubscribers(sighting: SightingPushInput): Promise<PushFanoutResult> {
  if (!isPushServerConfigured()) {
    return { matched: 0, sent: 0, removed: 0, failed: 0 };
  }

  const eventKey = sightingEventKey(sighting.id);
  const subscribers = await findSubscribersInRadius(sighting.lat, sighting.lng, { eventKey });
  return deliverBatch(subscribers, eventKey, (sub) =>
    buildSightingNotificationPayload(sighting, { lat: sub.lat, lng: sub.lng }),
  );
}

/**
 * Pushes a weigh-scale open alert to subscribers inside the radius who opted in
 * to scale alerts, deduped to once per 3-hour window.
 */
export async function notifyScaleOpenSubscribers(
  scale: ScaleOpenPushInput,
  nowMs = Date.now(),
): Promise<PushFanoutResult> {
  if (!isPushServerConfigured()) {
    return { matched: 0, sent: 0, removed: 0, failed: 0 };
  }

  const eventKey = scaleOpenEventKey(scale.id, nowMs);
  const subscribers = await findSubscribersInRadius(scale.lat, scale.lng, {
    eventKey,
    requireScales: true,
  });
  return deliverBatch(subscribers, eventKey, (sub) =>
    buildScaleOpenNotificationPayload(scale, { lat: sub.lat, lng: sub.lng }),
  );
}

/** Sends a single test alert to a specific browser subscription so the user can verify delivery. */
export async function sendTestPushNotification(
  endpoint: string,
): Promise<{ ok: true } | { ok: false; expired?: boolean; error: string }> {
  if (!isPushServerConfigured()) {
    return { ok: false, error: "Push notifications aren't configured on the server yet." };
  }
  if (!isValidPushEndpoint(endpoint)) {
    return { ok: false, error: "Invalid push subscription." };
  }

  const db = sql();
  const rows = (await db`
    select id, endpoint, p256dh, auth, lat, lng, label, radius_km, notify_scales, enabled, last_notified_at, updated_at
    from push_subscriptions
    where endpoint = ${endpoint} and enabled = true
    limit 1
  `) as SubscriptionRow[];

  const sub = rows[0];
  if (!sub) {
    return { ok: false, error: "No active push alert subscription found for this device." };
  }

  const area = sub.label ? `of ${sub.label}` : "of your saved spot";
  const payload: PushPayload = {
    title: "AB DOT Watch alerts active",
    body: `You'll be alerted for DOT sightings within ${sub.radius_km} km ${area}.`,
    url: "/",
    tag: "dotlocations-test",
    icon: "/icons/icon-192.png",
    badge: "/icons/maskable-192.png",
  };

  try {
    await sendNotification(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      JSON.stringify(payload),
      sendOptions(),
    );
    return { ok: true };
  } catch (err) {
    if (isExpiredPushError(err)) {
      await db`delete from push_subscriptions where id = ${sub.id}`.catch(() => {});
      return { ok: false, expired: true, error: "Your browser subscription expired. Please re-enable alerts." };
    }
    console.warn(`[push] test delivery failed for subscription ${sub.id}`, err);
    return { ok: false, error: "Couldn't deliver the test alert right now. Please try again." };
  }
}
