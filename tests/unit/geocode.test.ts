import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closestPoint, expandRoad, geocodeInAlberta, hitPoints, splitIntersection } from "@/lib/ingest/geocode";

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
  });
});

describe("hitPoints / closestPoint", () => {
  it("reads nested GeoJSON as lat/lng", () =>
    expect(hitPoints({ lat: "0", lon: "0", display_name: "", geojson: { type: "MultiLineString", coordinates: [[[-114, 51], [-114.1, 51.1]]] } })).toEqual([
      { lat: 51, lng: -114 },
      { lat: 51.1, lng: -114.1 },
    ]));

  it("falls back to the centre", () =>
    expect(hitPoints({ lat: "51", lon: "-114", display_name: "" })).toEqual([{ lat: 51, lng: -114 }]));

  it("finds the closest pair's midpoint", () => {
    const r = closestPoint([{ lat: 51, lng: -114 }, { lat: 51, lng: -114.2 }], [{ lat: 51.001, lng: -114.2 }, { lat: 52, lng: -114 }]);
    expect(r?.lat).toBeCloseTo(51.0005);
    expect(r?.lng).toBeCloseTo(-114.2);
    expect(r!.gap).toBeLessThan(200);
  });
});

describe("geocodeInAlberta", () => {
  const fetchMock = vi.fn();
  const json = (body: unknown) => new Response(JSON.stringify(body));
  const line = (coords: [number, number][]) => ({ lat: "0", lon: "0", display_name: "road", category: "highway", geojson: { type: "LineString", coordinates: coords } });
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
      .mockResolvedValueOnce(json([line([[-114.3, 50.99], [-114.21, 50.99], [-114.1, 50.99]])]))
      .mockResolvedValueOnce(json([line([[-114.21, 50.95], [-114.211, 50.9905], [-114.21, 51.05]])]));
    const place = await run(geocodeInAlberta("Glenmore Trail & Stoney Trail, Calgary, Alberta"));
    expect(place).toMatchObject({ precise: true });
    expect(place!.lat).toBeCloseTo(50.99, 2);
    expect(place!.lng).toBeCloseTo(-114.21, 2);
    const urls = fetchMock.mock.calls.map(([u]) => new URL(u as string));
    expect(urls[1].searchParams.get("q")).toBe("Glenmore Trail, Alberta");
    expect(urls[1].searchParams.get("polygon_geojson")).toBe("1");
  });

  it("falls back to the cross street, not precise, when roads don't meet", async () => {
    fetchMock
      .mockResolvedValueOnce(json([{ lat: "51.05", lon: "-114.07", display_name: "Calgary", category: "place" }]))
      .mockResolvedValueOnce(json([line([[-114.3, 50.9], [-114.1, 50.9]])]))
      .mockResolvedValueOnce(json([line([[-114.0, 51.2], [-113.9, 51.2]])]))
      .mockResolvedValueOnce(json([])) // whole query
      .mockResolvedValueOnce(json([{ lat: "51.1", lon: "-114.2", display_name: "Stoney Trail", category: "highway" }]));
    expect(await run(geocodeInAlberta("Glenmore Trail & Stoney Trail, Calgary, Alberta"))).toMatchObject({
      lat: 51.1,
      lng: -114.2,
      precise: false,
    });
  });

  it("marks a town-only hit as not precise", async () => {
    fetchMock.mockResolvedValueOnce(json([{ lat: "52.27", lon: "-113.81", display_name: "Red Deer", category: "place" }]));
    expect(await run(geocodeInAlberta("Red Deer, Alberta"))).toMatchObject({ precise: false });
  });

  it("rejects hits outside Alberta", async () => {
    fetchMock.mockResolvedValueOnce(json([{ lat: "49.2", lon: "-123.1", display_name: "Vancouver", category: "highway" }]));
    expect(await run(geocodeInAlberta("Somewhere"))).toBeNull();
  });
});
