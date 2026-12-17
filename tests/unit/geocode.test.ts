import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closestPoint,
  expandRoad,
  geocodeInAlberta,
  nearestOnRoad,
  roadMatches,
  snapToRoad,
  splitIntersection,
} from "@/lib/ingest/geocode";

describe("splitIntersection", () => {
  it("splits roads from the area", () =>
    expect(splitIntersection("Glenmore Trail & Stoney Trail, Calgary, Alberta")).toEqual({
      a: "Glenmore Trail",
      b: "Stoney Trail",
      area: "Calgary",
    }));

  it("expands Hwy and accepts 'and' / 'at'", () => {
    expect(splitIntersection("Hwy 63 and Hwy 55, Grassland, Alberta")).toEqual({
      a: "Highway 63",
      b: "Highway 55",
      area: "Grassland",
    });
    expect(splitIntersection("Hwy 2 at Leduc")?.b).toBe("Leduc");
  });

  it("returns null for a plain place", () => expect(splitIntersection("Deerfoot Trail, Calgary, Alberta")).toBeNull());
});

describe("expandRoad", () => {
  it("handles variants", () => {
    expect(expandRoad("Hwy #2")).toBe("Highway 2");
    expect(expandRoad("hwy. 16A")).toBe("Highway 16A");
    expect(expandRoad("Glenmore Trail")).toBe("Glenmore Trail");
    expect(expandRoad("QE2")).toBe("Highway 2");
    expect(expandRoad("QEII")).toBe("Highway 2");
  });
});

describe("roadMatches", () => {
  it("matches named roads by prefix", () => {
    expect(roadMatches("Glenmore Trail", { name: "Glenmore Trail SW" })).toBe(true);
    expect(roadMatches("Glenmore Trail", { name: "Glenmore Trail" })).toBe(true);
    expect(roadMatches("Glenmore Trail", { name: "Glenmore Trailway" })).toBe(false);
    expect(roadMatches("Stoney Trail", { name: "Glenmore Trail" })).toBe(false);
  });

  it("matches highways by ref or name, not lookalike numbers", () => {
    expect(roadMatches("Highway 63", { ref: "63" })).toBe(true);
    expect(roadMatches("Highway 63", { ref: "AB 63;AB 55" })).toBe(true);
    expect(roadMatches("Highway 2", { name: "Highway 2" })).toBe(true);
    expect(roadMatches("Highway 2", { ref: "22" })).toBe(false);
    expect(roadMatches("Highway 2", { ref: "2A" })).toBe(false);
  });
});

describe("closestPoint", () => {
  it("finds the closest pair's midpoint", () => {
    const r = closestPoint(
      [
        { lat: 51, lng: -114 },
        { lat: 51, lng: -114.2 },
      ],
      [
        { lat: 51.001, lng: -114.2 },
        { lat: 52, lng: -114 },
      ],
    );
    expect(r?.lat).toBeCloseTo(51.0005);
    expect(r?.lng).toBeCloseTo(-114.2);
    expect(r!.gap).toBeLessThan(200);
  });
});

describe("geocodeInAlberta", () => {
  const fetchMock = vi.fn();
  const json = (body: unknown) => new Response(JSON.stringify(body));
  const way = (name: string, coords: [number, number][]) => ({
    tags: { highway: "motorway", name },
    geometry: coords.map(([lon, lat]) => ({ lat, lon })),
  });
  const run = async <T>(p: Promise<T>) => {
    await vi.runAllTimersAsync();
    return p;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("pins where two roads meet near the town", async () => {
    fetchMock
      .mockResolvedValueOnce(json([{ lat: "51.05", lon: "-114.07", display_name: "Calgary", category: "place" }]))
      .mockResolvedValueOnce(
        json({
          elements: [
            way("Glenmore Trail SW", [
              [-114.3, 50.99],
              [-114.21, 50.99],
              [-114.1, 50.99],
            ]),
            way("Stoney Trail SW", [
              [-114.21, 50.95],
              [-114.211, 50.9905],
              [-114.21, 51.05],
            ]),
          ],
        }),
      );
    const place = await run(geocodeInAlberta("Glenmore Trail & Stoney Trail, Calgary, Alberta"));
    expect(place).toMatchObject({ precise: true });
    expect(place!.lat).toBeCloseTo(50.99, 2);
    expect(place!.lng).toBeCloseTo(-114.21, 2);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain("overpass");
    const query = new URLSearchParams(init.body as URLSearchParams).get("data")!;
    expect(query).toContain('[~"^name$"~"^Glenmore Trail([^A-Za-z]|$)",i]');
    expect(query).toContain("(50.7500,-114.5200,51.3500,-113.6200)");
  });

  it("falls back to the cross street, not precise, when the roads aren't found meeting", async () => {
    fetchMock
      .mockResolvedValueOnce(json([{ lat: "51.05", lon: "-114.07", display_name: "Calgary", category: "place" }]))
      .mockResolvedValueOnce(json({ elements: [] }))
      .mockResolvedValueOnce(json([])) // whole query
      .mockResolvedValueOnce(json([{ lat: "51.1", lon: "-114.2", display_name: "Stoney Trail", category: "highway" }]));
    expect(await run(geocodeInAlberta("Glenmore Trail & Stoney Trail, Calgary, Alberta"))).toMatchObject({
      lat: 51.1,
      lng: -114.2,
      precise: false,
    });
  });

  it("marks a town-only hit as not precise", async () => {
    fetchMock.mockResolvedValueOnce(
      json([{ lat: "52.27", lon: "-113.81", display_name: "Red Deer", category: "place" }]),
    );
    expect(await run(geocodeInAlberta("Red Deer, Alberta"))).toMatchObject({ precise: false });
  });

  it("rejects hits outside Alberta", async () => {
    fetchMock.mockResolvedValueOnce(
      json([{ lat: "49.2", lon: "-123.1", display_name: "Vancouver", category: "highway" }]),
    );
    expect(await run(geocodeInAlberta("Somewhere"))).toBeNull();
  });
});

// Hwy 16 passing north of Acheson as two one-way carriageways, plus Hwy 16A to the south.
const pts = (coords: [number, number][]) => coords.map(([lat, lng]) => ({ lat, lng }));
const hwy16Wb = {
  tags: { highway: "motorway", ref: "16", oneway: "yes" },
  geometry: pts([
    [53.5652, -113.7],
    [53.5652, -113.85],
  ]),
};
const hwy16Eb = {
  tags: { highway: "motorway", ref: "16", oneway: "yes" },
  geometry: pts([
    [53.5648, -113.85],
    [53.5648, -113.7],
  ]),
};
const ramp = {
  tags: { highway: "motorway_link", ref: "16" },
  geometry: pts([
    [53.55, -113.77],
    [53.546, -113.771],
  ]),
};
const acheson = { lat: 53.545, lng: -113.77 };

describe("nearestOnRoad", () => {
  it("lands on the carriageway for the travel direction, not a ramp", () => {
    const wb = nearestOnRoad(acheson, [hwy16Eb, hwy16Wb, ramp], "WB");
    expect(wb?.lat).toBeCloseTo(53.5652, 4);
    expect(wb?.lng).toBeCloseTo(-113.77, 4);
    expect(nearestOnRoad(acheson, [hwy16Eb, hwy16Wb, ramp], "EB")?.lat).toBeCloseTo(53.5648, 4);
  });

  it("takes the nearest carriageway when the direction is unknown", () =>
    expect(nearestOnRoad(acheson, [hwy16Eb, hwy16Wb], null)?.lat).toBeCloseTo(53.5648, 4));

  it("returns null with no ways", () => expect(nearestOnRoad(acheson, [], "WB")).toBeNull());
});

describe("snapToRoad", () => {
  const fetchMock = vi.fn();
  const place = { ...acheson, displayName: "Acheson", precise: true };
  const overpass = (ways: { tags: Record<string, string>; geometry: { lat: number; lng: number }[] }[]) =>
    new Response(
      JSON.stringify({
        elements: ways.map((w) => ({ tags: w.tags, geometry: w.geometry.map((g) => ({ lat: g.lat, lon: g.lng })) })),
      }),
    );

  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("moves a pin in the town onto the highway the post names", async () => {
    const hwy16a = {
      tags: { highway: "primary", ref: "16A" },
      geometry: pts([
        [53.546, -113.7],
        [53.546, -113.85],
      ]),
    };
    fetchMock.mockResolvedValueOnce(overpass([hwy16Wb, hwy16Eb, hwy16a]));
    const snapped = await snapToRoad(place, "Hwy 16", "WB");
    expect(snapped).toMatchObject({ displayName: "Acheson", precise: true });
    expect(snapped.lat).toBeCloseTo(53.5652, 4);
    const query = new URLSearchParams((fetchMock.mock.calls[0][1] as RequestInit).body as URLSearchParams).get("data")!;
    expect(query).toContain("around:8000,53.54500,-113.77000");
  });

  it("leaves the pin when the road isn't nearby, isn't named, or Overpass fails", async () => {
    fetchMock.mockResolvedValueOnce(overpass([]));
    expect(await snapToRoad(place, "Hwy 16", "WB")).toBe(place);
    expect(await snapToRoad(place, null, "WB")).toBe(place);
    fetchMock.mockResolvedValueOnce(new Response("busy", { status: 504 }));
    expect(await snapToRoad(place, "Hwy 16", "WB")).toBe(place);
  });
});
