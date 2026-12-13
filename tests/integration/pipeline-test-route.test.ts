import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(() => "event-1"),
  flush: vi.fn(async () => true),
}));
vi.mock("@sentry/nextjs", () => sentry);

import { GET } from "@/app/api/pipeline-test/route";

const SECRET = "test-cron-secret";
const call = (auth: string | null = `Bearer ${SECRET}`) =>
  GET(new Request("https://dotlocations.test/api/pipeline-test", auth ? { headers: { authorization: auth } } : {}));

describe("GET /api/pipeline-test", () => {
  beforeEach(() => vi.stubEnv("CRON_SECRET", SECRET));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    sentry.captureException.mockClear();
    sentry.flush.mockClear();
  });

  it("rejects requests without the cron secret, and every request when it is unset", async () => {
    expect((await call(null)).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("sends one uniquely fingerprinted test error to Sentry and waits for it to go out", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z"), toFake: ["Date"] });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: "2026-12-13T12:00:00.000Z", eventId: "event-1" });
    expect(sentry.captureException).toHaveBeenCalledWith(new Error("Pipeline test: sent at 2026-12-13T12:00:00.000Z"), {
      fingerprint: ["pipeline-test", "2026-12-13T12:00:00.000Z"],
      tags: { pipeline_test: "true" },
    });
    expect(sentry.flush).toHaveBeenCalledOnce();
  });
});
