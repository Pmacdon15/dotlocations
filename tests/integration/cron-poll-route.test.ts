import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const start = vi.hoisted(() => vi.fn());
vi.mock("workflow/api", () => ({ start }));
vi.mock("@/workflows/poll-sources", () => ({ pollSourcesForADay: "pollSourcesForADay" }));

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

  it("starts a 24-poll run by default", async () => {
    const res = await call();
    expect(await res.json()).toEqual({ started: "run_123", polls: 24 });
    expect(start).toHaveBeenCalledWith("pollSourcesForADay", [24]);
  });

  it("honours a valid ?polls=N and ignores an invalid one", async () => {
    expect(await (await call("?polls=3")).json()).toMatchObject({ polls: 3 });
    expect(await (await call("?polls=99")).json()).toMatchObject({ polls: 24 });
    expect(await (await call("?polls=abc")).json()).toMatchObject({ polls: 24 });
  });

  it("polls until the next daily cron with ?polls=until-cron", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T03:30:00Z"));
    expect(await (await call("?polls=until-cron")).json()).toMatchObject({ polls: 9 });

    vi.setSystemTime(new Date("2026-12-10T12:05:00Z"));
    expect(await (await call("?polls=until-cron")).json()).toMatchObject({ polls: 1 });
  });
});
