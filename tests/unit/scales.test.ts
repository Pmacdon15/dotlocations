import { describe, expect, it } from "vitest";
import { isInAlberta } from "@/lib/geo";
import { mentionsAlbertaPlace, shouldParsePost } from "@/lib/ingest/prefilter";
import { isAcceptedScaleReport } from "@/lib/ingest/sources";
import { buildKml } from "@/lib/kml";
import { SCALE_MAX_FROM_OFFICIAL_M, scaleMoveProblem } from "@/lib/move-rules";
import {
  cellLabel,
  currentScaleStatus,
  emptyPattern,
  MIN_PATTERN_REPORTS,
  PATTERN_CELLS,
  patternCell,
  STATUS_FRESH_FOR_MS,
  usuallyOpenBlocks,
  usualStatusAt,
} from "@/lib/scale-status";
import { getScale, isScaleId, SCALE_IDS, SCALES, scaleSearchNames, scaleTitle } from "@/lib/scales";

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
    postUrl: null,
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

describe("scales in the KML feed", () => {
  it("lists every scale with its fresh status", () => {
    const kml = buildKml([], NOW, [
      {
        scaleId: "coutts-vis",
        latest: { status: "open", at: ago(10 * 60 * 1000), source: "manual", postUrl: null },
        pattern: emptyPattern(),
      },
      {
        scaleId: "leduc-vis",
        latest: { status: "closed", at: ago(STATUS_FRESH_FOR_MS + 1), source: "manual", postUrl: null },
        pattern: emptyPattern(),
      },
    ]);
    expect(kml.match(/<Placemark>/g)).toHaveLength(SCALES.length);
    expect(kml).toContain("Coutts scale (Hwy 4) (open)");
    expect(kml).toContain("#scale_open");
    expect(kml).toContain("<name>Leduc scale (Hwy 2)</name>");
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

  it("puts an adjusted scale at its new spot in the KML feed", () => {
    const kml = buildKml([], NOW, [
      { scaleId: "coutts-vis", latest: null, pattern: emptyPattern(), position: { lat: 49.007, lng: -111.976 } },
    ]);
    expect(kml).toContain("<coordinates>-111.976,49.007,0</coordinates>");
    expect(kml).not.toContain("<coordinates>-111.97562,49.00551,0</coordinates>");
  });
});
