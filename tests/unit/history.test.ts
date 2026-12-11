import { describe, expect, it } from "vitest";
import {
  albertaDateString,
  albertaStartOfDayMs,
  buildActivityBuckets,
  buildHeatPoints,
  computeHistoryWindow,
  formatAlbertaAxisTick,
  formatAlbertaDateTime,
  type HistoricalSighting,
  isHistoryRangeKey,
  isValidDateString,
  normalizeReportEvents,
  rankHotspots,
  shiftDateString,
  sightingsAtTime,
  stepForTimestamp,
  timeBeforeSnapshot,
  timestampForStep,
} from "@/lib/history";

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

function makeSighting(overrides: Partial<HistoricalSighting> = {}): HistoricalSighting {
  return {
    id: "s-1",
    lat: 53.5461,
    lng: -113.4938,
    label: "Hwy 2 at Leduc",
    road: "Highway 2",
    direction: "SB",
    lowConfidence: false,
    firstReportedAt: "2026-12-08T15:00:00.000Z",
    lastConfirmedAt: "2026-12-08T15:00:00.000Z",
    confirmations: ["2026-12-08T15:00:00.000Z"],
    notThereEvents: [],
    sourceLink: null,
    ...overrides,
  };
}

describe("normalizeReportEvents", () => {
  it("sorts events and deduplicates not_there votes per confirmation interval", () => {
    const result = normalizeReportEvents(
      [
        { kind: "not_there", at: "2026-12-08T16:30:00Z", voter: "v1" },
        { kind: "sighting", at: "2026-12-08T15:00:00Z", voter: "v0" },
        { kind: "not_there", at: "2026-12-08T16:00:00Z", voter: "v1" },
        { kind: "not_there", at: "2026-12-08T16:15:00Z", voter: "v2" },
        { kind: "sighting", at: "2026-12-08T17:00:00Z", voter: "v3" },
        { kind: "not_there", at: "2026-12-08T17:30:00Z", voter: "v1" },
      ],
      "2026-12-08T15:00:00Z",
      "2026-12-08T17:00:00Z",
    );

    expect(result.confirmations).toEqual(["2026-12-08T15:00:00.000Z", "2026-12-08T17:00:00.000Z"]);
    // v1's second vote before the 17:00 confirmation is ignored; v1's vote after 17:00 counts again.
    expect(result.notThereEvents).toEqual([
      "2026-12-08T16:00:00.000Z",
      "2026-12-08T16:15:00.000Z",
      "2026-12-08T17:30:00.000Z",
    ]);
  });

  it("falls back to firstReportedAt and lastConfirmedAt when events are empty", () => {
    const result = normalizeReportEvents([], "2026-12-08T15:00:00Z", "2026-12-08T18:00:00Z");
    expect(result.confirmations).toEqual(["2026-12-08T15:00:00.000Z", "2026-12-08T18:00:00.000Z"]);
    expect(result.notThereEvents).toEqual([]);
  });
});

describe("sightingsAtTime", () => {
  it("replays the 4 h active / 12 h unconfirmed / gone lifecycle accurately", () => {
    const t0 = Date.parse("2026-12-08T15:00:00.000Z");
    const sighting = makeSighting({
      firstReportedAt: new Date(t0).toISOString(),
      lastConfirmedAt: new Date(t0).toISOString(),
      confirmations: [new Date(t0).toISOString()],
    });

    // Before first report -> invisible
    expect(sightingsAtTime([sighting], t0 - MIN)).toEqual([]);

    // 1 hour after report -> active (red)
    const active = sightingsAtTime([sighting], t0 + HOUR);
    expect(active).toHaveLength(1);
    expect(active[0].state).toBe("active");
    expect(active[0].confirmationCount).toBe(1);

    // 5 hours after report -> unconfirmed (grey)
    const unconfirmed = sightingsAtTime([sighting], t0 + 5 * HOUR);
    expect(unconfirmed).toHaveLength(1);
    expect(unconfirmed[0].state).toBe("unconfirmed");

    // 12 hours after report -> gone
    expect(sightingsAtTime([sighting], t0 + 12 * HOUR)).toEqual([]);
  });

  it("handles re-confirmations and Not there votes at arbitrary historical timestamps", () => {
    const t0 = Date.parse("2026-12-08T15:00:00.000Z");
    const tNotThere = t0 + 1 * HOUR;
    const tReconfirm = t0 + 5 * HOUR;
    const sighting = makeSighting({
      firstReportedAt: new Date(t0).toISOString(),
      lastConfirmedAt: new Date(tReconfirm).toISOString(),
      confirmations: [new Date(t0).toISOString(), new Date(tReconfirm).toISOString()],
      notThereEvents: [new Date(tNotThere).toISOString()],
    });

    // At 1h 30m: marked "Not there", so unconfirmed with 1 vote
    const grey = sightingsAtTime([sighting], t0 + 90 * MIN);
    expect(grey).toHaveLength(1);
    expect(grey[0].state).toBe("unconfirmed");
    expect(grey[0].notThereVotes).toBe(1);
    expect(grey[0].confirmationCount).toBe(1);

    // At 6h (1h after reconfirmation): red again, votes cleared, count = 2
    const revived = sightingsAtTime([sighting], t0 + 6 * HOUR);
    expect(revived).toHaveLength(1);
    expect(revived[0].state).toBe("active");
    expect(revived[0].notThereVotes).toBe(0);
    expect(revived[0].confirmationCount).toBe(2);
    expect(revived[0].lastConfirmedAt).toBe(new Date(tReconfirm).toISOString());
  });

  it("sorts snapshot sightings by most recently confirmed first", () => {
    const t = Date.parse("2026-12-08T18:00:00.000Z");
    const older = makeSighting({
      id: "older",
      firstReportedAt: "2026-12-08T15:00:00.000Z",
      lastConfirmedAt: "2026-12-08T15:00:00.000Z",
      confirmations: ["2026-12-08T15:00:00.000Z"],
    });
    const newer = makeSighting({
      id: "newer",
      firstReportedAt: "2026-12-08T17:30:00.000Z",
      lastConfirmedAt: "2026-12-08T17:30:00.000Z",
      confirmations: ["2026-12-08T17:30:00.000Z"],
    });

    const snap = sightingsAtTime([older, newer], t);
    expect(snap.map((s) => s.id)).toEqual(["newer", "older"]);
  });
});

describe("buildActivityBuckets", () => {
  it("computes sighting counts per bucket and identifies peak activity", () => {
    const startMs = Date.parse("2026-12-08T07:00:00.000Z");
    const endMs = Date.parse("2026-12-09T07:00:00.000Z");
    const s1 = makeSighting({
      id: "s1",
      firstReportedAt: "2026-12-08T15:00:00.000Z",
      lastConfirmedAt: "2026-12-08T15:00:00.000Z",
      confirmations: ["2026-12-08T15:00:00.000Z"],
    });
    const s2 = makeSighting({
      id: "s2",
      firstReportedAt: "2026-12-08T16:00:00.000Z",
      lastConfirmedAt: "2026-12-08T16:00:00.000Z",
      confirmations: ["2026-12-08T16:00:00.000Z"],
    });

    const summary = buildActivityBuckets([s1, s2], startMs, endMs, 25);
    expect(summary.buckets).toHaveLength(25);
    expect(summary.maxTotal).toBe(2);
    expect(summary.peak).not.toBeNull();
    expect(summary.peak?.active).toBe(2);
  });

  it("returns null peak when no sightings exist in the window", () => {
    const summary = buildActivityBuckets([], 1000, 5000, 10);
    expect(summary.maxTotal).toBe(0);
    expect(summary.peak).toBeNull();
  });
});

describe("Alberta calendar and window helpers", () => {
  it("handles MST, MDT, and DST transition days accurately", () => {
    // 2025 historical dates (immutable in IANA tzdata across platforms):
    // Winter (MST = UTC-7): 2025-12-09 00:00 MT == 2025-12-09T07:00:00Z
    expect(new Date(albertaStartOfDayMs("2025-12-09")).toISOString()).toBe("2025-12-09T07:00:00.000Z");
    // Summer (MDT = UTC-6): 2025-07-15 00:00 MT == 2025-07-15T06:00:00Z
    expect(new Date(albertaStartOfDayMs("2025-07-15")).toISOString()).toBe("2025-07-15T06:00:00.000Z");

    // DST fall-back day (2025-11-02): 25-hour local day
    const fallBackHours = (albertaStartOfDayMs("2025-11-03") - albertaStartOfDayMs("2025-11-02")) / HOUR;
    expect(fallBackHours).toBe(25);

    // DST spring-forward day (2025-03-09): 23-hour local day
    const springForwardHours = (albertaStartOfDayMs("2025-03-10") - albertaStartOfDayMs("2025-03-09")) / HOUR;
    expect(springForwardHours).toBe(23);
  });

  it("validates and shifts YYYY-MM-DD dates", () => {
    expect(isValidDateString("2026-12-09")).toBe(true);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("not-a-date")).toBe(false);
    expect(shiftDateString("2026-03-01", -1)).toBe("2026-02-28");
    expect(albertaDateString(Date.parse("2025-12-10T04:00:00Z"))).toBe("2025-12-09");
    expect(isHistoryRangeKey("7d")).toBe(true);
    expect(isHistoryRangeKey("99d")).toBe(false);
  });

  it("computes clamped history windows and round-trips slider steps", () => {
    const nowMs = Date.parse("2026-12-09T21:30:00Z");
    // Future date clamps to today and caps endMs at nowMs
    const clamped = computeHistoryWindow("1d", "2026-12-25", nowMs);
    expect(clamped.endDate).toBe("2026-12-09");
    expect(clamped.startDate).toBe("2026-12-09");
    expect(clamped.endMs).toBe(nowMs);
    expect(timestampForStep(clamped, 0)).toBe(clamped.startMs);
    expect(timestampForStep(clamped, clamped.stepCount)).toBe(nowMs);

    // Past date covers full day up to 11:59 PM MT
    const past = computeHistoryWindow("7d", "2026-12-05", nowMs);
    expect(past.startDate).toBe("2026-11-29");
    expect(past.endDate).toBe("2026-12-05");
    const midMs = Math.round((past.startMs + past.endMs) / 2);
    const step = stepForTimestamp(past, midMs);
    expect(Math.abs(timestampForStep(past, step) - midMs)).toBeLessThanOrEqual(past.stepMs);
  });

  it("formats snapshot-relative durations and Alberta labels", () => {
    const atMs = Date.parse("2025-12-08T18:00:00.000Z");
    expect(timeBeforeSnapshot("2025-12-08T17:59:30.000Z", atMs)).toBe("just then");
    expect(timeBeforeSnapshot("2025-12-08T17:35:00.000Z", atMs)).toBe("25 min earlier");
    expect(timeBeforeSnapshot("2025-12-08T16:00:00.000Z", atMs)).toBe("2 h earlier");
    expect(timeBeforeSnapshot("2025-12-08T15:45:00.000Z", atMs)).toBe("2 h 15 min earlier");
    expect(formatAlbertaDateTime(atMs)).toContain("2025");
    expect(formatAlbertaAxisTick(atMs, "1d")).toMatch(/11:00/);
    expect(formatAlbertaAxisTick(atMs, "7d")).toContain("Dec");
  });
});

describe("heat map", () => {
  const start = Date.parse("2026-11-12T07:00:00.000Z");
  const end = Date.parse("2026-12-11T20:00:00.000Z");

  it("weights each sighting by its reports inside the window", () => {
    const points = buildHeatPoints(
      [
        makeSighting({
          id: "a",
          confirmations: ["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"],
        }),
        makeSighting({ id: "old", confirmations: ["2026-10-01T00:00:00.000Z"] }),
      ],
      start,
      end,
    );
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ id: "a", weight: 2, lastReportedAt: "2026-12-02T00:00:00.000Z" });
  });

  it("falls back to the first report when there is no report log", () => {
    const points = buildHeatPoints(
      [makeSighting({ confirmations: [], firstReportedAt: "2026-12-05T00:00:00.000Z" })],
      start,
      end,
    );
    expect(points[0]?.weight).toBe(1);
  });

  it("merges nearby sightings into ranked hotspots", () => {
    const base = { label: null, road: null, direction: null, lastReportedAt: "2026-12-01T00:00:00.000Z" };
    const spots = rankHotspots(
      [
        { ...base, id: "a", lat: 53.5, lng: -113.5, weight: 3, label: "Leduc" },
        { ...base, id: "b", lat: 53.505, lng: -113.5, weight: 2, lastReportedAt: "2026-12-03T00:00:00.000Z" },
        { ...base, id: "c", lat: 51.0, lng: -114.0, weight: 4, label: "Calgary" },
      ],
      1500,
    );
    expect(spots.map((s) => [s.label, s.reports, s.sightings])).toEqual([
      ["Leduc", 5, 2],
      ["Calgary", 4, 1],
    ]);
    expect(spots[0]?.lastReportedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(rankHotspots([], 1500)).toEqual([]);
  });
});
