import { describe, expect, it } from "vitest";
import { foldSightingsIntoScales } from "@/lib/scale-sightings";
import { emptyPattern, type ScaleReportSummary } from "@/lib/scale-status";
import { getScale, SIGHTING_AT_SCALE_M } from "@/lib/scales";

const airdrie = getScale("airdrie-vis")!;
// About 1 m of latitude in degrees.
const M = 1 / 111_320;

function summary(over: Partial<ScaleReportSummary> = {}): ScaleReportSummary {
  return { scaleId: "airdrie-vis", latest: null, pattern: emptyPattern(), position: null, ...over };
}

function sighting(id: string, metersNorth: number, at: string, base: { lat: number; lng: number } = airdrie) {
  return { id, lat: base.lat + metersNorth * M, lng: base.lng, lastConfirmedAt: at, sourceLink: null };
}

describe("foldSightingsIntoScales", () => {
  it("hides a sighting on a scale and shows the scale open from it", () => {
    const at = "2026-12-18T18:00:00.000Z";
    const { sightings, summaries } = foldSightingsIntoScales([sighting("a", 40, at)], [summary()]);
    expect(sightings).toEqual([]);
    expect(summaries[0].latest).toEqual({ status: "open", at, source: "manual", sourceLink: null });
  });

  it("keeps a sighting down the highway", () => {
    const s = sighting("a", SIGHTING_AT_SCALE_M + 200, "2026-12-18T18:00:00.000Z");
    const { sightings, summaries } = foldSightingsIntoScales([s], [summary()]);
    expect(sightings).toEqual([s]);
    expect(summaries[0].latest).toBeNull();
  });

  it("leaves a newer scale report in charge", () => {
    const closed = { status: "closed" as const, at: "2026-12-18T19:00:00.000Z", source: "manual", sourceLink: null };
    const { sightings, summaries } = foldSightingsIntoScales(
      [sighting("a", 0, "2026-12-18T18:00:00.000Z")],
      [summary({ latest: closed })],
    );
    expect(sightings).toEqual([]);
    expect(summaries[0].latest).toBe(closed);
  });

  it("counts where visitors adjusted the scale to", () => {
    const moved = { lat: airdrie.lat + 2_000 * M, lng: airdrie.lng };
    const { sightings } = foldSightingsIntoScales(
      [sighting("a", 20, "2026-12-18T18:00:00.000Z", moved)],
      [summary({ position: moved })],
    );
    expect(sightings).toEqual([]);
  });

  it("still opens the scale when scale reports failed to load", () => {
    const { summaries } = foldSightingsIntoScales([sighting("a", 0, "2026-12-18T18:00:00.000Z")], []);
    expect(summaries.map((r) => [r.scaleId, r.latest?.status])).toEqual([["airdrie-vis", "open"]]);
  });
});
