import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.hoisted(() => vi.fn());
const dbMock = vi.hoisted(() => vi.fn());

vi.mock("web-push", () => ({
  sendNotification,
}));

vi.mock("@/lib/db", () => ({
  sql: () => dbMock,
}));

import { notifyScaleOpenSubscribers, notifySightingSubscribers, sendTestPushNotification } from "@/lib/push";

const EDMONTON = { lat: 53.5461, lng: -113.4938 };
const LEDUC = { lat: 53.2594, lng: -113.5511 };

function makeSub(
  id: string,
  endpoint: string,
  overrides: Partial<{ lat: number; lng: number; radius_km: number }> = {},
) {
  return {
    id,
    endpoint,
    p256dh: "p256dh-key",
    auth: "auth-secret",
    lat: overrides.lat ?? EDMONTON.lat,
    lng: overrides.lng ?? EDMONTON.lng,
    label: "Edmonton",
    radius_km: overrides.radius_km ?? 50,
    notify_scales: true,
    enabled: true,
    last_notified_at: null,
    updated_at: "2026-12-10T12:00:00.000Z",
  };
}

describe("push delivery", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "pub-test-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "priv-test-key");
    vi.stubEnv("VAPID_SUBJECT", "https://abdotwatch.com");
    sendNotification.mockReset();
    dbMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("no-ops cleanly when VAPID keys are not configured", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    const res = await notifySightingSubscribers({
      id: "s-1",
      lat: LEDUC.lat,
      lng: LEDUC.lng,
      label: "Hwy 2 near Leduc",
      source: "facebook",
    });
    expect(res).toEqual({ matched: 0, sent: 0, removed: 0, failed: 0 });
    expect(dbMock).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("delivers personalized payloads to matched subscribers, records deliveries, and cleans up 410 subscriptions", async () => {
    const okSub = makeSub("sub-1", "https://fcm.googleapis.com/fcm/send/ok");
    const goneSub = makeSub("sub-2", "https://fcm.googleapis.com/fcm/send/gone");
    const errSub = makeSub("sub-3", "https://fcm.googleapis.com/fcm/send/err");

    const queries: string[] = [];
    dbMock.mockImplementation((strings: TemplateStringsArray) => {
      const query = strings.join("?").replace(/\s+/g, " ").trim();
      queries.push(query);
      if (query.startsWith("with candidates")) {
        return Promise.resolve([okSub, goneSub, errSub]);
      }
      return Promise.resolve([]);
    });

    sendNotification.mockImplementation((sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("/gone")) {
        return Promise.reject({ statusCode: 410 });
      }
      if (sub.endpoint.endsWith("/err")) {
        return Promise.reject(new Error("transient network error"));
      }
      return Promise.resolve({});
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await notifySightingSubscribers({
      id: "sighting-99",
      lat: LEDUC.lat,
      lng: LEDUC.lng,
      label: "Hwy 2 near Leduc",
      direction: "SB",
      source: "facebook",
    });
    warnSpy.mockRestore();

    expect(res).toEqual({ matched: 3, sent: 1, removed: 1, failed: 1 });
    expect(sendNotification).toHaveBeenCalledTimes(3);

    const firstPayload = JSON.parse(sendNotification.mock.calls[0][1] as string);
    expect(firstPayload.url).toBe("/?sighting=sighting-99");
    expect(firstPayload.body).toContain("Hwy 2 near Leduc");

    expect(queries.some((q) => q.startsWith("insert into push_deliveries"))).toBe(true);
    expect(queries.some((q) => q.startsWith("update push_subscriptions set last_notified_at"))).toBe(true);
    expect(queries.some((q) => q.startsWith("delete from push_subscriptions"))).toBe(true);
  });

  it("delivers scale-open alerts with scale dedup key", async () => {
    const sub = makeSub("sub-scale", "https://web.push.apple.com/scale-1");
    dbMock.mockImplementation((strings: TemplateStringsArray) => {
      const query = strings.join("?").replace(/\s+/g, " ").trim();
      if (query.startsWith("with candidates")) return Promise.resolve([sub]);
      return Promise.resolve([]);
    });
    sendNotification.mockResolvedValue({});

    const res = await notifyScaleOpenSubscribers(
      {
        id: "leduc-vis",
        title: "Leduc VIS (Hwy 2)",
        lat: LEDUC.lat,
        lng: LEDUC.lng,
        source: "manual",
      },
      Date.UTC(2026, 11, 10, 15, 0, 0),
    );

    expect(res).toEqual({ matched: 1, sent: 1, removed: 0, failed: 0 });
    const payload = JSON.parse(sendNotification.mock.calls[0][1] as string);
    expect(payload.url).toBe("/?scale=leduc-vis");
    expect(payload.title).toContain("Weigh scale open");
  });

  it("cleans up an expired subscription when sending a test notification", async () => {
    const sub = makeSub("sub-test", "https://fcm.googleapis.com/fcm/send/expired");
    const deleted: boolean[] = [];
    dbMock.mockImplementation((strings: TemplateStringsArray) => {
      const query = strings.join("?").replace(/\s+/g, " ").trim();
      if (query.startsWith("select id, endpoint")) return Promise.resolve([sub]);
      if (query.startsWith("delete from push_subscriptions")) deleted.push(true);
      return Promise.resolve([]);
    });
    sendNotification.mockRejectedValue({ statusCode: 410 });

    const res = await sendTestPushNotification(sub.endpoint);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.expired).toBe(true);
    expect(deleted).toHaveLength(1);
  });
});
