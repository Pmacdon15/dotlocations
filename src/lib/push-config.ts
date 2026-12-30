import { distanceMeters } from "@/lib/geo";
import { PLATFORM_LABELS, type SourcePlatform } from "@/lib/ingest/sources";
import { compassDirection, formatDistance, type LatLng } from "@/lib/nearby";

/**
 * Push alerts stay off in the UI until a VAPID public key is configured in
 * NEXT_PUBLIC_VAPID_PUBLIC_KEY (and VAPID_PRIVATE_KEY on the server).
 */
export const pushPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";
export const pushEnabled = Boolean(pushPublicKey);

export const PUSH_RADII_KM = [10, 25, 50, 100, 150, 250] as const;
export const MIN_PUSH_RADIUS_KM = 5;
export const MAX_PUSH_RADIUS_KM = 500;
export const DEFAULT_PUSH_RADIUS_KM = 50;

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
  icon: string;
  badge: string;
};

export type PushSubscriptionSummary = {
  id: string;
  lat: number;
  lng: number;
  label: string | null;
  radiusKm: number;
  notifyScales: boolean;
  enabled: boolean;
  lastNotifiedAt: string | null;
  updatedAt: string;
};

/** Converts a URL-safe base64 VAPID public key into the Uint8Array required by PushManager.subscribe(). */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[::1?\]$/i,
  /^\[fc/i,
  /^\[fd/i,
  /^\[fe80:/i,
  /\.local$/i,
  /\.internal$/i,
];

/** Rejects non-HTTPS or private/loopback URLs so server-side push sends can't be turned into SSRF. */
export function isValidPushEndpoint(endpoint: string): boolean {
  if (!endpoint || endpoint.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (!parsed.hostname || parsed.username || parsed.password) return false;
  return !PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname));
}

/**
 * The browser push services alerts are sent through: FCM (Chrome, Android,
 * Opera, Samsung Internet, Brave), Mozilla's (Firefox), Apple's (Safari) and
 * WNS (Edge on Windows). Each matches itself and its subdomains.
 */
const PUSH_SERVICE_DOMAINS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
] as const;

/**
 * True for a valid endpoint on a known browser push service. New subscriptions
 * and every send require it, so the server only ever sends to those services,
 * never to another host someone saved as an endpoint.
 */
export function isKnownPushService(endpoint: string): boolean {
  if (!isValidPushEndpoint(endpoint)) return false;
  const host = new URL(endpoint).hostname.toLowerCase();
  return PUSH_SERVICE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function clampPushRadiusKm(radiusKm: number): number {
  if (!Number.isFinite(radiusKm)) return DEFAULT_PUSH_RADIUS_KM;
  return Math.min(MAX_PUSH_RADIUS_KM, Math.max(MIN_PUSH_RADIUS_KM, Math.round(radiusKm)));
}

/** True when a target point falls inside a subscriber's configured radius (inclusive). */
export function isWithinRadiusKm(origin: LatLng, target: LatLng, radiusKm: number): boolean {
  return distanceMeters(origin, target) <= radiusKm * 1000;
}

export type SightingPushInput = {
  id: string;
  lat: number;
  lng: number;
  label?: string | null;
  road?: string | null;
  direction?: string | null;
  source: "manual" | SourcePlatform;
};

/** Builds a subscriber-personalized Web Push payload with distance and bearing from their watch center. */
export function buildSightingNotificationPayload(sighting: SightingPushInput, subscriberOrigin: LatLng): PushPayload {
  const meters = distanceMeters(subscriberOrigin, sighting);
  const bearing = compassDirection(subscriberOrigin, sighting);
  const place = sighting.label || sighting.road || "Alberta DOT sighting";
  const dirPart = sighting.direction ? ` · ${sighting.direction}` : "";
  const sourcePart =
    sighting.source === "manual" ? "Community report" : `Scanned from ${PLATFORM_LABELS[sighting.source]}`;

  return {
    title: `DOT sighting · ${formatDistance(meters)} ${bearing}`,
    body: `${place}${dirPart} — ${sourcePart}`,
    url: `/?sighting=${encodeURIComponent(sighting.id)}`,
    tag: `sighting-${sighting.id}`,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
  };
}

export type ScaleOpenPushInput = {
  id: string;
  title: string;
  lat: number;
  lng: number;
  source: "manual" | SourcePlatform;
};

/** Builds a Web Push payload when a fixed weigh scale inside a subscriber's radius is reported open. */
export function buildScaleOpenNotificationPayload(scale: ScaleOpenPushInput, subscriberOrigin: LatLng): PushPayload {
  const meters = distanceMeters(subscriberOrigin, scale);
  const bearing = compassDirection(subscriberOrigin, scale);
  const sourcePart = scale.source === "manual" ? "Community report" : `Scanned from ${PLATFORM_LABELS[scale.source]}`;

  return {
    title: `Weigh scale open · ${formatDistance(meters)} ${bearing}`,
    body: `${scale.title} reported open — ${sourcePart}`,
    url: `/?scale=${encodeURIComponent(scale.id)}`,
    tag: `scale-open-${scale.id}`,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
  };
}

/** 3-hour dedup bucket key matching SCALE_STATUS_MS so open scales don't re-alert within the same window. */
export function scaleOpenEventKey(scaleId: string, nowMs = Date.now()): string {
  const bucket = Math.floor(nowMs / (3 * 60 * 60 * 1000));
  return `scale:${scaleId}:${bucket}`;
}

export function sightingEventKey(sightingId: string): string {
  return `sighting:${sightingId}`;
}
