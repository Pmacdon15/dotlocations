import { describe, expect, it } from "vitest";
import {
  compassDirection,
  formatDistance,
  matchSightings,
  summarizeNearby,
  withDistance,
} from "@/lib/nearby";

const CALGARY = { lat: 51.0447, lng: -114.0719 };
const AIRDRIE = { lat: 51.2917, lng: -114.0144 }; // ~28 km N of Calgary
const OKOTOKS = { lat: 50.7255, lng: -113.9749 }; // ~36 km S of Calgary
const EDMONTON = { lat: 53.5461, lng: -113.4938 }; // ~280 km N of Calgary

describe("formatDistance", () => {
  it("formats meters and kilometers cleanly", () => {
    expect(formatDistance(0)).toBe("0 m");
    expect(formatDistance(452)).toBe("450 m");
    expect(formatDistance(1420)).toBe("1.4 km");
    expect(formatDistance(9940)).toBe("9.9 km");
    expect(formatDistance(14_600)).toBe("15 km");
  });
});

describe("compassDirection", () => {
  it("computes 8-point compass bearings", () => {
    expect(compassDirection(CALGARY, AIRDRIE)).toBe("N");
    expect(compassDirection(CALGARY, OKOTOKS)).toBe("S");
    expect(compassDirection({ lat: 51, lng: -114 }, { lat: 51, lng: -113 })).toBe("E");
    expect(compassDirection({ lat: 51, lng: -114 }, { lat: 51, lng: -115 })).toBe("W");
    expect(compassDirection({ lat: 51, lng: -114 }, { lat: 52, lng: -112.5 })).toBe("NE");
  });
});

describe("withDistance & summarizeNearby", () => {
  const sightings = [
    { id: "edm", ...EDMONTON, state: "active" as const },
    { id: "oko", ...OKOTOKS, state: "unconfirmed" as const },
    { id: "air", ...AIRDRIE, state: "active" as const },
  ];

  it("sorts sightings closest first", () => {
    const sorted = withDistance(CALGARY, sightings);
    expect(sorted.map((s) => s.id)).toEqual(["air", "oko", "edm"]);
  });

  it("splits sightings within radius and tracks active count", () => {
    const res = summarizeNearby(CALGARY, sightings, 50);
    expect(res.withinRadius.map((s) => s.id)).toEqual(["air", "oko"]);
    expect(res.activeWithinCount).toBe(1);
    expect(res.closestOutside).toBeNull();
  });

  it("returns the single closest sighting when none fall inside the radius", () => {
    const res = summarizeNearby(CALGARY, sightings, 10);
    expect(res.withinRadius).toEqual([]);
    expect(res.activeWithinCount).toBe(0);
    expect(res.closestOutside?.id).toBe("air");
  });
});

describe("matchSightings", () => {
  const sightings = [
    { id: "1", label: "Hwy 2 scales at Leduc", road: "Highway 2", direction: "SB" },
    { id: "2", label: "Deerfoot & Glenmore", road: "Deerfoot Trail", direction: "NB" },
    { id: "3", label: "Hwy 16 near Edson", road: "Highway 16", direction: "WB" },
  ];

  it("matches all query tokens across label, road, and direction", () => {
    expect(matchSightings("leduc sb", sightings).map((s) => s.id)).toEqual(["1"]);
    expect(matchSightings("hwy", sightings).map((s) => s.id)).toEqual(["1", "3"]);
    expect(matchSightings("deerfoot", sightings).map((s) => s.id)).toEqual(["2"]);
  });

  it("ignores single-character queries", () => {
    expect(matchSightings("h", sightings)).toEqual([]);
  });
});
