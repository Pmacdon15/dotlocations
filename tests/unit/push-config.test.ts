import { describe, expect, it } from "vitest";
import {
  buildScaleOpenNotificationPayload,
  buildSightingNotificationPayload,
  clampPushRadiusKm,
  DEFAULT_PUSH_RADIUS_KM,
  isKnownPushService,
  isValidPushEndpoint,
  isWithinRadiusKm,
  MAX_PUSH_RADIUS_KM,
  MIN_PUSH_RADIUS_KM,
  scaleOpenEventKey,
  sightingEventKey,
  urlBase64ToUint8Array,
} from "@/lib/push-config";

const EDMONTON = { lat: 53.5461, lng: -113.4938 };
const LEDUC = { lat: 53.2594, lng: -113.5511 }; // ~32 km S of Edmonton
const CALGARY = { lat: 51.0447, lng: -114.0719 }; // ~281 km S of Edmonton

describe("push-config", () => {
  describe("isValidPushEndpoint", () => {
    it("accepts real HTTPS push service endpoints", () => {
      expect(isValidPushEndpoint("https://fcm.googleapis.com/fcm/send/abc123")).toBe(true);
      expect(isValidPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/token")).toBe(true);
      expect(isValidPushEndpoint("https://web.push.apple.com/QAbc123")).toBe(true);
    });

    it("rejects non-HTTPS, private, loopback, credentialed, or invalid URLs", () => {
      expect(isValidPushEndpoint("")).toBe(false);
      expect(isValidPushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
      expect(isValidPushEndpoint("https://localhost/push")).toBe(false);
      expect(isValidPushEndpoint("https://127.0.0.1/push")).toBe(false);
      expect(isValidPushEndpoint("https://169.254.169.254/latest/meta-data")).toBe(false);
      expect(isValidPushEndpoint("https://10.0.0.1/push")).toBe(false);
      expect(isValidPushEndpoint("https://192.168.1.5/push")).toBe(false);
      expect(isValidPushEndpoint("https://172.16.0.1/push")).toBe(false);
      expect(isValidPushEndpoint("https://[::1]/push")).toBe(false);
      expect(isValidPushEndpoint("https://user:pass@fcm.googleapis.com/send")).toBe(false);
      expect(isValidPushEndpoint("not-a-url")).toBe(false);
    });
  });

  describe("isKnownPushService", () => {
    it("accepts endpoints on the browser push services", () => {
      expect(isKnownPushService("https://fcm.googleapis.com/fcm/send/abc123")).toBe(true);
      expect(isKnownPushService("https://android.googleapis.com/gcm/send/abc123")).toBe(true);
      expect(isKnownPushService("https://updates.push.services.mozilla.com/wpush/v2/token")).toBe(true);
      expect(isKnownPushService("https://web.push.apple.com/QAbc123")).toBe(true);
      expect(isKnownPushService("https://wns2-bl2p.notify.windows.com/w/?token=abc")).toBe(true);
    });

    it("rejects endpoints on any other host", () => {
      expect(isKnownPushService("https://example.com/push")).toBe(false);
      expect(isKnownPushService("https://fcm.googleapis.com.example.com/fcm/send/abc")).toBe(false);
      expect(isKnownPushService("https://evilpush.apple.com.example.net/abc")).toBe(false);
      expect(isKnownPushService("https://notpush.services.mozilla.com.evil.io/x")).toBe(false);
      expect(isKnownPushService("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
      expect(isKnownPushService("not-a-url")).toBe(false);
    });
  });

  describe("clampPushRadiusKm", () => {
    it("clamps and rounds radius values within bounds", () => {
      expect(clampPushRadiusKm(2)).toBe(MIN_PUSH_RADIUS_KM);
      expect(clampPushRadiusKm(999)).toBe(MAX_PUSH_RADIUS_KM);
      expect(clampPushRadiusKm(49.6)).toBe(50);
      expect(clampPushRadiusKm(Number.NaN)).toBe(DEFAULT_PUSH_RADIUS_KM);
    });
  });

  describe("isWithinRadiusKm", () => {
    it("matches targets inside the configured radius and rejects those outside", () => {
      expect(isWithinRadiusKm(EDMONTON, LEDUC, 50)).toBe(true);
      expect(isWithinRadiusKm(EDMONTON, LEDUC, 25)).toBe(false);
      expect(isWithinRadiusKm(EDMONTON, CALGARY, 100)).toBe(false);
      expect(isWithinRadiusKm(EDMONTON, CALGARY, 300)).toBe(true);
    });
  });

  describe("urlBase64ToUint8Array", () => {
    it("decodes unpadded URL-safe base64 strings into raw bytes", () => {
      // "hello?" in base64url is "aGVsbG8_" (uses '_' instead of '/', no padding)
      const bytes = urlBase64ToUint8Array("aGVsbG8_");
      expect(new TextDecoder().decode(bytes)).toBe("hello?");
    });
  });

  describe("payload builders", () => {
    it("builds a sighting payload with distance, bearing, source label, and deep link", () => {
      const payload = buildSightingNotificationPayload(
        {
          id: "sighting-123",
          lat: LEDUC.lat,
          lng: LEDUC.lng,
          label: "Hwy 2 near Leduc",
          direction: "SB",
          source: "facebook",
        },
        EDMONTON,
      );

      expect(payload.title).toMatch(/^DOT sighting · \d+ km S$/);
      expect(payload.body).toBe("Hwy 2 near Leduc · SB — Scanned from Facebook");
      expect(payload.url).toBe("/?sighting=sighting-123");
      expect(payload.tag).toBe("sighting-sighting-123");
      expect(payload.icon).toBe("/icons/icon-192.png");
      expect(payload.badge).toBe("/icons/badge-96.png");
    });

    it("uses Community report wording for manual reports and falls back when label is missing", () => {
      const payload = buildSightingNotificationPayload(
        {
          id: "s-2",
          lat: EDMONTON.lat,
          lng: EDMONTON.lng,
          label: null,
          road: "Hwy 16",
          direction: null,
          source: "manual",
        },
        EDMONTON,
      );

      expect(payload.body).toBe("Hwy 16 — Community report");
    });

    it("builds a scale-open payload with 3-hour dedup buckets", () => {
      const payload = buildScaleOpenNotificationPayload(
        {
          id: "leduc-vis",
          title: "Leduc VIS (Hwy 2)",
          lat: LEDUC.lat,
          lng: LEDUC.lng,
          source: "reddit",
        },
        EDMONTON,
      );

      expect(payload.title).toMatch(/^Weigh scale open · \d+ km S$/);
      expect(payload.body).toBe("Leduc VIS (Hwy 2) reported open — Scanned from Reddit");
      expect(payload.url).toBe("/?scale=leduc-vis");
      expect(payload.tag).toBe("scale-open-leduc-vis");

      const t0 = Date.UTC(2026, 11, 10, 12, 0, 0);
      expect(scaleOpenEventKey("leduc-vis", t0)).toBe(scaleOpenEventKey("leduc-vis", t0 + 2 * 3600 * 1000));
      expect(scaleOpenEventKey("leduc-vis", t0)).not.toBe(scaleOpenEventKey("leduc-vis", t0 + 3 * 3600 * 1000));
      expect(sightingEventKey("abc")).toBe("sighting:abc");
    });
  });
});
