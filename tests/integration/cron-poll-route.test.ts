import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const start = vi.hoisted(() => vi.fn());
vi.mock("workflow/api", () => ({ start }));
vi.mock("@/workflows/poll-sources", () => ({ pollSources: "pollSources" }));

import { GET } from "@/app/api/cron/poll/route";

const SECRET = "test-cron-secret";
const call = (query = "", auth: string | null = `Bearer ${SECRET}`) =>
  GET(new Request(`https://dotlocations.test/api/cron/poll${query}`, auth ? { headers: { authorization: auth } } : {}));

describe("GET /api/cron/poll", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.stubEnv("SCRAPECREATORS_API_KEY", "sc-key");
    vi.stubEnv("ANTHROPIC_API_KEY", "anthropic-key");
    start.mockResolvedValue({ runId: "run_123" });
    vi.useFakeTimers({ toFake: ["Date"] });
    // 10:30 am MDT, a daytime poll hour. Tests use dates whose Alberta offset
    // is the same in every tzdata version (later ones keep MDT all year).
    vi.setSystemTime(new Date("2026-07-10T16:30:00Z"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    start.mockReset();
  });

  it("rejects requests without the cron secret", async () => {
    const noAuth = await call("", null);
    const wrong = await call("", "Bearer nope");
    expect(noAuth.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(start).not.toHaveBeenCalled();
  });

  it("rejects every request when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const res = await call("", "Bearer ");
    expect(res.status).toBe(401);
  });

  it("skips the run when an API key is missing", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ skipped: "ANTHROPIC_API_KEY not set" });
    expect(start).not.toHaveBeenCalled();
  });

  it("starts a poll for the current Alberta half hour", async () => {
    const res = await call();
    expect(await res.json()).toEqual({ started: "run_123", hour: 10 });
    expect(start).toHaveBeenCalledWith("pollSources", [10, true]);
  });

  it("polls every half hour from 6 am to 6 pm Alberta time, then only at 10 pm and 2 am", async () => {
    const onTheHour: number[] = [];
    const halfPast: number[] = [];
    for (let utc = 0; utc < 24; utc++) {
      for (const minute of [0, 30]) {
        vi.setSystemTime(new Date(Date.UTC(2026, 6, 10, utc, minute, 30)));
        const body = await (await call()).json();
        if (body.started) (minute ? halfPast : onTheHour).push(body.hour);
      }
    }
    expect(onTheHour.sort((a, b) => a - b)).toEqual([2, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 22]);
    expect(halfPast.sort((a, b) => a - b)).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });

  it("skips off-schedule night hours without starting a run", async () => {
    vi.setSystemTime(new Date("2026-07-10T06:00:00Z")); // midnight MDT
    const res = await call();
    expect(await res.json()).toEqual({ skipped: "no poll scheduled at 0:00 Alberta time", hour: 0 });
    expect(start).not.toHaveBeenCalled();
  });

  it("follows Alberta's UTC offset through the year", async () => {
    vi.setSystemTime(new Date("2025-12-10T13:00:00Z")); // 6 am MST
    expect(await (await call()).json()).toMatchObject({ hour: 6, started: "run_123" });
    vi.setSystemTime(new Date("2026-07-10T12:00:00Z")); // 6 am MDT
    expect(await (await call()).json()).toMatchObject({ hour: 6, started: "run_123" });
  });
});
