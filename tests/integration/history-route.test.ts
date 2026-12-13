import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const getHistoricalSightings = vi.hoisted(() => vi.fn());
const getHistoricalScaleReports = vi.hoisted(() => vi.fn(async () => [] as unknown[]));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => {}),
}));
vi.mock("@/dal/history", () => ({
  getHistoricalSightings,
  getHistoricalScaleReports,
}));

import { GET } from "@/app/api/sightings/history/route";

const call = (query: string) => GET(new NextRequest(`https://dotlocations.test/api/sightings/history?${query}`));

describe("GET /api/sightings/history", () => {
  afterEach(() => {
    getHistoricalSightings.mockReset();
  });

  it("rejects missing or invalid timestamps with 400", async () => {
    const res = await call("from=nope&to=also-nope");
    expect(res.status).toBe(400);
    expect(getHistoricalSightings).not.toHaveBeenCalled();
  });

  it("rejects inverted ranges where from is after to", async () => {
    const res = await call("from=2026-12-09T12:00:00Z&to=2026-12-08T12:00:00Z");
    expect(res.status).toBe(400);
    expect(getHistoricalSightings).not.toHaveBeenCalled();
  });

  it("rejects windows longer than 31 days", async () => {
    const res = await call("from=2026-10-01T00:00:00Z&to=2026-12-09T00:00:00Z");
    expect(res.status).toBe(400);
    expect(getHistoricalSightings).not.toHaveBeenCalled();
  });

  it("returns historical sightings with long cache control for settled past windows", async () => {
    const sample = [
      {
        id: "s-1",
        lat: 53.5,
        lng: -113.5,
        label: "Hwy 2",
        road: "Highway 2",
        direction: "NB",
        lowConfidence: false,
        firstReportedAt: "2020-01-02T15:00:00.000Z",
        lastConfirmedAt: "2020-01-02T15:00:00.000Z",
        confirmations: ["2020-01-02T15:00:00.000Z"],
        notThereEvents: [],
        sourceLink: null,
      },
    ];
    getHistoricalSightings.mockResolvedValueOnce(sample);

    const res = await call("from=2020-01-01T00:00:00Z&to=2020-01-03T00:00:00Z");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=3600");
    const body = await res.json();
    expect(body.degraded).toBe(false);
    expect(body.sightings).toEqual(sample);
    expect(getHistoricalSightings).toHaveBeenCalledWith("2020-01-01T00:00:00.000Z", "2020-01-03T00:00:00.000Z");
  });

  it("uses short cache control for windows overlapping the live 12-hour period", async () => {
    getHistoricalSightings.mockResolvedValueOnce([]);
    const now = Date.now();
    const from = new Date(now - 24 * 60 * 60 * 1000).toISOString();
    const to = new Date(now).toISOString();

    const res = await call(`from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
  });

  it("returns a degraded uncached response when the database query fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getHistoricalSightings.mockRejectedValueOnce(new Error("db down"));

    const res = await call("from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ sightings: [], degraded: true });
    errSpy.mockRestore();
  });

  it("returns the window's scale reports alongside the sightings", async () => {
    const scaleReports = [
      { scaleId: "airdrie-vis", status: "open", at: "2020-01-02T15:00:00.000Z", source: "manual", sourceLink: null },
    ];
    getHistoricalSightings.mockResolvedValueOnce([]);
    getHistoricalScaleReports.mockResolvedValueOnce(scaleReports);

    const res = await call("from=2020-01-01T00:00:00Z&to=2020-01-03T00:00:00Z");
    const body = await res.json();
    expect(body.scaleReports).toEqual(scaleReports);
    expect(body.scalesDegraded).toBe(false);
    expect(getHistoricalScaleReports).toHaveBeenCalledWith("2020-01-01T00:00:00.000Z", "2020-01-03T00:00:00.000Z");
  });

  it("keeps sightings but stops caching when only the scale reports fail", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getHistoricalSightings.mockResolvedValueOnce([]);
    getHistoricalScaleReports.mockRejectedValueOnce(new Error("db down"));

    const res = await call("from=2020-01-01T00:00:00Z&to=2020-01-03T00:00:00Z");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ degraded: false, scalesDegraded: true, scaleReports: [] });
    errSpy.mockRestore();
  });
});
