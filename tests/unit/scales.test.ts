import { describe, expect, it } from "vitest";
import { isInAlberta } from "@/lib/geo";
import { mentionsAlbertaPlace, shouldParsePost } from "@/lib/ingest/prefilter";
import { isAcceptedScaleReport } from "@/lib/ingest/sources";
import { SCALE_MAX_FROM_OFFICIAL_M, scaleMoveProblem } from "@/lib/move-rules";
import {
  cellLabel,
  currentScaleStatus,
  emptyPattern,
  type HistoricalScaleReport,
  latestScaleReportsAt,
  MIN_PATTERN_REPORTS,
  PATTERN_CELLS,
  patternCell,
  STATUS_FRESH_FOR_MS,
  scaleReportsInWindow,
  usuallyOpenBlocks,
  usualStatusAt,
} from "@/lib/scale-status";
import {
  couldReachScale,
  getScale,
  isScaleId,
  SCALE_IDS,
  SCALE_SWITCH_WINDOW_MS,
  SCALES,
  SIGHTING_AT_SCALE_M,
  scaleAtSpot,
  scaleSearchNames,
  scaleTitle,
} from "@/lib/scales";

const NOW = Date.parse("2026-12-08T16:30:00Z"); // Tuesday 9:30 am in Alberta (MST, UTC-7)
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("scale list", () => {
  it("has the 41 scales from the official list, each in Alberta with a unique id", () => {
    expect(SCALES).toHaveLength(41);
    expect(new Set(SCALE_IDS).size).toBe(SCALES.length);
    for (const s of SCALES) {
      expect(isInAlberta(s.lat, s.lng), s.id).toBe(true);
      expect(s.id).toMatch(/^[a-z0-9-]+-(vis|mis)$/);
      expect(s.name.toLowerCase().endsWith(s.kind)).toBe(true);
    }
    expect(SCALES.filter((s) => s.kind === "vis")).toHaveLength(17);
  });

  it("finds scales by id and names them for people", () => {
    const airdrie = getScale("airdrie-vis");
    expect(airdrie && scaleTitle(airdrie)).toBe("Airdrie scale (Hwy 2)");
    expect(airdrie && scaleSearchNames(airdrie)).toEqual(["Airdrie", "Balzac"]);
    expect(isScaleId("nowhere-vis")).toBe(false);
  });
});

describe("scale status", () => {
  const report = (status: "open" | "closed", age: number) => ({
    status,
    at: ago(age),
    source: "manual",
    sourceLink: null,
  });

  it("follows the newest report for 3 hours, then is unknown", () => {
    expect(currentScaleStatus(null, NOW)).toBe("unknown");
    expect(currentScaleStatus(report("open", 0), NOW)).toBe("open");
    expect(currentScaleStatus(report("closed", STATUS_FRESH_FOR_MS - 1), NOW)).toBe("closed");
    expect(currentScaleStatus(report("open", STATUS_FRESH_FOR_MS), NOW)).toBe("unknown");
  });

  it("buckets times by weekday and 3-hour block in Alberta time", () => {
    // Tuesday (2) 9:30 am → block 3 (9 am–12 pm).
    expect(patternCell(NOW)).toBe(2 * 8 + 3);
    // 2026-12-09T05:00Z is still Tuesday, 10 pm, in Alberta.
    expect(patternCell("2026-12-09T05:00:00Z")).toBe(2 * 8 + 7);
    // Summer time (MDT, UTC-6): 2026-07-06T12:00Z is Monday 6 am.
    expect(patternCell("2026-07-06T12:00:00Z")).toBe(1 * 8 + 2);
    expect(cellLabel(2 * 8 + 3)).toBe("Tue 9 am–12 pm");
    expect(cellLabel(5 * 8 + 7)).toBe("Fri 9 pm–12 am");
    expect(cellLabel(0)).toBe("Sun 12–3 am");
  });

  it("says what a weekday block usually is once there are enough reports", () => {
    const pattern = emptyPattern();
    expect(pattern.open).toHaveLength(PATTERN_CELLS);
    const cell = patternCell(NOW);

    pattern.open[cell] = MIN_PATTERN_REPORTS - 1;
    expect(usualStatusAt(pattern, NOW)).toBeNull();

    pattern.open[cell] = 3;
    pattern.closed[cell] = 1;
    expect(usualStatusAt(pattern, NOW)).toEqual({ status: "open", reports: 4 });

    pattern.closed[cell] = 3;
    expect(usualStatusAt(pattern, NOW)).toBeNull(); // a tie says nothing

    pattern.closed[cell] = 5;
    expect(usualStatusAt(pattern, NOW)?.status).toBe("closed");
  });

  it("lists the blocks most often reported open", () => {
    const pattern = emptyPattern();
    pattern.open[2 * 8 + 2] = 5; // Tue 6–9 am
    pattern.open[3 * 8 + 2] = 3; // Wed 6–9 am
    pattern.open[4 * 8 + 2] = 1; // too few
    pattern.open[1 * 8 + 4] = 4; // Mon 12–3 pm, but closed more often
    pattern.closed[1 * 8 + 4] = 6;
    expect(usuallyOpenBlocks(pattern)).toEqual(["Tue 6–9 am", "Wed 6–9 am"]);
  });
});

describe("scale posts", () => {
  it("lets posts that name a scale town through the prefilter", () => {
    expect(mentionsAlbertaPlace("Coutts scale open")).toBe(true);
    expect(mentionsAlbertaPlace("burmis scales closed")).toBe(true);
    expect(shouldParsePost("Balzac scales are open", { requireAlbertaContext: true })).toBe(true);
    expect(shouldParsePost("Weigh scale open at Dunmore", {})).toBe(true);
    expect(shouldParsePost("Coutts border lineup is long", {})).toBe(false);
  });

  it("accepts a scale report only with a scale, a status and enough confidence", () => {
    const base = { scale_id: "coutts-vis", scale_status: "open" as const, confidence: 0.9 };
    expect(isAcceptedScaleReport(base, undefined)).toBe(true);
    expect(isAcceptedScaleReport({ ...base, scale_id: null }, undefined)).toBe(false);
    expect(isAcceptedScaleReport({ ...base, scale_status: null }, undefined)).toBe(false);
    expect(isAcceptedScaleReport({ ...base, confidence: 0.6 }, { minConfidence: 0.8 })).toBe(false);
  });
});

describe("adjusting a scale's location", () => {
  const official = { lat: 49.00551, lng: -111.97562 }; // Coutts VIS
  const check = (to: { lat: number; lng: number }, from = official) => ({
    official,
    from,
    to,
    myRecentMoves: 0,
    movedByOtherRecently: false,
  });

  it("allows a small correction near the official spot", () => {
    expect(scaleMoveProblem(check({ lat: 49.008, lng: -111.977 }))).toBeNull();
  });

  it("keeps the scale within 3 km of the official spot, even after earlier moves", () => {
    const far = { lat: official.lat + 0.04, lng: official.lng }; // about 4.4 km north
    expect(scaleMoveProblem(check(far))).toMatch(/within 3 km of the official location/);
    const nearPrevious = { lat: official.lat + 0.025, lng: official.lng };
    expect(scaleMoveProblem(check(far, nearPrevious))).toMatch(/within 3 km/);
    expect(SCALE_MAX_FROM_OFFICIAL_M).toBe(3000);
  });

  it("keeps the usual move limits", () => {
    expect(scaleMoveProblem({ ...check({ lat: 49.008, lng: -111.977 }), movedByOtherRecently: true })).toMatch(
      /Someone just adjusted/,
    );
    expect(scaleMoveProblem(check({ lat: 50, lng: -125 }))).toMatch(/inside Alberta/);
  });
});

describe("latestScaleReportsAt", () => {
  const HOUR = 60 * 60 * 1000;
  const report = (scaleId: string, status: "open" | "closed", msAgo: number): HistoricalScaleReport => ({
    scaleId,
    status,
    at: ago(msAgo),
    source: "manual",
    sourceLink: null,
  });

  it("picks each scale's newest report made at or before the selected time", () => {
    const reports = [
      report("airdrie-vis", "open", 5 * HOUR),
      report("airdrie-vis", "closed", 2 * HOUR),
      report("airdrie-vis", "open", 1 * HOUR),
      report("ardrossan-vis", "closed", 3 * HOUR),
    ];
    const at = NOW - 90 * 60 * 1000;
    const latest = latestScaleReportsAt(reports, at);
    expect(latest.get("airdrie-vis")?.status).toBe("closed");
    expect(latest.get("ardrossan-vis")?.status).toBe("closed");
    expect(currentScaleStatus(latest.get("airdrie-vis") ?? null, at)).toBe("closed");
  });

  it("ignores reports made after the selected time", () => {
    const latest = latestScaleReportsAt([report("airdrie-vis", "open", 1 * HOUR)], NOW - 2 * HOUR);
    expect(latest.has("airdrie-vis")).toBe(false);
  });

  it("does not depend on the order reports arrive in", () => {
    const reports = [report("airdrie-vis", "open", 1 * HOUR), report("airdrie-vis", "closed", 2 * HOUR)];
    expect(latestScaleReportsAt(reports, NOW).get("airdrie-vis")?.status).toBe("open");
  });
});

describe("scaleReportsInWindow", () => {
  const HOUR = 60 * 60 * 1000;
  const report = (status: "open" | "closed", msAgo: number): HistoricalScaleReport => ({
    scaleId: "ardrossan-vis",
    status,
    at: ago(msAgo),
    source: "facebook",
    sourceLink: { href: "https://facebook.com/post", kind: "post", platform: "facebook", platformLabel: "Facebook" },
  });

  it("keeps only the reports made inside the window, oldest first", () => {
    const reports = [report("closed", 1 * HOUR), report("open", 30 * HOUR), report("open", 50 * HOUR)];
    const inWindow = scaleReportsInWindow(reports, NOW - 48 * HOUR, NOW);
    expect(inWindow.map((r) => r.status)).toEqual(["open", "closed"]);
    expect(inWindow[0].at).toBe(ago(30 * HOUR));
  });

  it("keeps a report long after it stopped deciding the status", () => {
    // A Saturday post is still in a 7-day window on Sunday, though the scale reads "no recent reports" by then.
    const inWindow = scaleReportsInWindow([report("open", 20 * HOUR)], NOW - 7 * 24 * HOUR, NOW);
    expect(inWindow).toHaveLength(1);
    expect(currentScaleStatus(inWindow[0], NOW)).toBe("unknown");
  });
});

describe("couldReachScale", () => {
  const MIN = 60 * 1000;
  const scale = (id: string) => {
    const s = getScale(id);
    if (!s) throw new Error(`no scale ${id}`);
    return s;
  };

  it("turns away a second scale reported seconds later", () => {
    // The 6:50 AM taps on Dec 13: Airdrie, then Coutts four seconds later.
    expect(couldReachScale(scale("airdrie-vis"), scale("coutts-vis"), 4000)).toBe(false);
    // Even the closest pair, Cheadle and Strathmore (about 2.8 km), takes over a minute.
    expect(couldReachScale(scale("cheadle-mis"), scale("strathmore-vis"), 30 * 1000)).toBe(false);
  });

  it("allows a scale that could have been driven to since", () => {
    expect(couldReachScale(scale("cheadle-mis"), scale("strathmore-vis"), 3 * MIN)).toBe(true);
    // Airdrie to Strathmore is about 34 km: 20 minutes is enough at highway speed, 10 is not.
    expect(couldReachScale(scale("airdrie-vis"), scale("strathmore-vis"), 20 * MIN)).toBe(true);
    expect(couldReachScale(scale("airdrie-vis"), scale("strathmore-vis"), 10 * MIN)).toBe(false);
  });

  it("allows anything once the switch window has passed, and the same spot any time", () => {
    expect(couldReachScale(scale("airdrie-vis"), scale("coutts-vis"), SCALE_SWITCH_WINDOW_MS)).toBe(true);
    expect(couldReachScale(scale("airdrie-vis"), scale("airdrie-vis"), 0)).toBe(true);
  });
});

describe("scaleAtSpot", () => {
  const airdrie = getScale("airdrie-vis")!;
  // About 1 m of latitude in degrees.
  const M = 1 / 111_320;

  it("finds the scale a sighting is reported at", () => {
    expect(scaleAtSpot({ lat: airdrie.lat + 50 * M, lng: airdrie.lng })?.id).toBe("airdrie-vis");
  });

  it("leaves a spot down the highway as its own sighting", () => {
    expect(scaleAtSpot({ lat: airdrie.lat + (SIGHTING_AT_SCALE_M + 200) * M, lng: airdrie.lng })).toBeUndefined();
  });

  it("counts where visitors adjusted the scale to", () => {
    const moved = { lat: airdrie.lat + 2_000 * M, lng: airdrie.lng };
    const spot = { lat: moved.lat + 30 * M, lng: moved.lng };
    expect(scaleAtSpot(spot)).toBeUndefined();
    expect(scaleAtSpot(spot, new Map([["airdrie-vis", moved]]))?.id).toBe("airdrie-vis");
  });
});
