import { describe, expect, it } from "vitest";
import { toPlace } from "@/lib/ingest/locate-post";

const base = {
  found: true,
  lat: 51.0,
  lng: -114.2,
  description: "Glenmore WB east of Stoney",
  ambiguous: false,
  confidence: 0.9,
};

describe("toPlace", () => {
  it("keeps a confident placement as precise", () =>
    expect(toPlace(base)).toEqual({
      lat: 51.0,
      lng: -114.2,
      displayName: base.description,
      precise: true,
      confidence: 0.9,
    }));

  it("caps an ambiguous placement and marks it not precise", () =>
    expect(toPlace({ ...base, ambiguous: true })).toMatchObject({ precise: false, confidence: 0.6 }));

  it("drops not-found, missing coords and spots outside Alberta", () => {
    expect(toPlace({ ...base, found: false })).toBeNull();
    expect(toPlace({ ...base, lat: null })).toBeNull();
    expect(toPlace({ ...base, lat: 49.28, lng: -123.12 })).toBeNull();
    expect(toPlace(null)).toBeNull();
  });
});
