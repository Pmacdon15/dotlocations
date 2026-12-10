import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  normalizeLocationQuery,
  parseNominatimResponse,
  parsePhotonResponse,
  searchAlbertaLocations,
} from "@/lib/location-search";

describe("normalizeLocationQuery", () => {
  it("expands highway shorthand and QE2", () => {
    expect(normalizeLocationQuery("  hwy 2  ")).toBe("Highway 2");
    expect(normalizeLocationQuery("Hwy #16A")).toBe("Highway 16A");
    expect(normalizeLocationQuery("QE2 south of Leduc")).toBe("Queen Elizabeth II Highway south of Leduc");
    expect(normalizeLocationQuery("Red Deer")).toBe("Red Deer");
  });
});

describe("parsePhotonResponse", () => {
  it("keeps Alberta results, formats counties distinctly, and drops BC hits inside the bounding box", () => {
    const places = parsePhotonResponse({
      features: [
        {
          geometry: { coordinates: [-113.5512, 53.2608] },
          properties: {
            osm_type: "R",
            osm_id: 1,
            type: "city",
            name: "Leduc",
            state: "Alberta",
            countrycode: "CA",
          },
        },
        {
          geometry: { coordinates: [-113.8017, 53.2272] },
          properties: {
            osm_type: "R",
            osm_id: 2,
            type: "county",
            name: "Leduc",
            state: "Alberta",
            countrycode: "CA",
          },
        },
        {
          // Golden, BC is inside Alberta's lat/lng rectangle, so state filtering must exclude it.
          geometry: { coordinates: [-116.9631, 51.2981] },
          properties: {
            osm_type: "N",
            osm_id: 3,
            type: "town",
            name: "Golden",
            state: "British Columbia",
            countrycode: "CA",
          },
        },
      ],
    });

    expect(places).toHaveLength(2);
    expect(places[0]).toMatchObject({
      id: "R:1",
      name: "Leduc",
      subtitle: "Alberta",
      label: "Leduc, Alberta",
      zoom: 11,
    });
    expect(places[1]).toMatchObject({
      id: "R:2",
      name: "Leduc County",
      subtitle: "Alberta",
      zoom: 10,
    });
  });

  it("deduplicates nearby segments of the same highway", () => {
    const places = parsePhotonResponse({
      features: [
        {
          geometry: { coordinates: [-114.0079, 51.0118] },
          properties: {
            osm_type: "W",
            osm_id: 10,
            osm_key: "highway",
            type: "street",
            name: "Deerfoot Trail SE",
            district: "Valleyfield",
            city: "Calgary",
            state: "Alberta",
            countrycode: "CA",
          },
        },
        {
          geometry: { coordinates: [-114.0075, 51.042] },
          properties: {
            osm_type: "W",
            osm_id: 11,
            osm_key: "highway",
            type: "street",
            name: "Deerfoot Trail SE",
            district: "Albert Park",
            city: "Calgary",
            state: "Alberta",
            countrycode: "CA",
          },
        },
      ],
    });

    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      name: "Deerfoot Trail SE",
      subtitle: "Valleyfield, Calgary, Alberta",
      zoom: 13,
    });
  });

  it("formats street addresses cleanly", () => {
    const places = parsePhotonResponse({
      features: [
        {
          geometry: { coordinates: [-114.0719, 51.0447] },
          properties: {
            osm_type: "N",
            osm_id: 99,
            type: "house",
            housenumber: "800",
            street: "MacLeod Trail SE",
            city: "Calgary",
            state: "Alberta",
            countrycode: "CA",
          },
        },
      ],
    });

    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      name: "800 MacLeod Trail SE",
      subtitle: "Calgary, Alberta",
      zoom: 13,
    });
  });
});

describe("parseNominatimResponse", () => {
  it("parses Alberta hits and rejects outside Alberta", () => {
    const places = parseNominatimResponse([
      {
        place_id: 42,
        lat: "52.2681",
        lon: "-113.8112",
        name: "Red Deer",
        display_name: "Red Deer, Alberta, Canada",
        type: "city",
        address: { city: "Red Deer", state: "Alberta" },
      },
      {
        place_id: 43,
        lat: "49.2827",
        lon: "-123.1207",
        name: "Vancouver",
        display_name: "Vancouver, British Columbia, Canada",
        type: "city",
        address: { city: "Vancouver", state: "British Columbia" },
      },
    ]);

    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      id: "nom:42",
      name: "Red Deer",
      subtitle: "Alberta",
      zoom: 11,
    });
  });
});

describe("searchAlbertaLocations", () => {
  const fetchMock = vi.fn();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("returns empty without calling network for queries under 2 characters", async () => {
    expect(await searchAlbertaLocations("a")).toEqual({ places: [], degraded: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("queries Photon with Alberta bbox and optional user bias", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        features: [
          {
            geometry: { coordinates: [-113.4938, 53.5461] },
            properties: {
              osm_type: "R",
              osm_id: 1,
              type: "city",
              name: "Edmonton",
              state: "Alberta",
              countrycode: "CA",
            },
          },
        ],
      }),
    );

    const res = await searchAlbertaLocations("Edm", { lat: 53.5, lng: -113.5 });
    expect(res.degraded).toBe(false);
    expect(res.places).toHaveLength(1);
    expect(res.places[0].name).toBe("Edmonton");

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.hostname).toBe("photon.komoot.io");
    expect(url.searchParams.get("bbox")).toBe("-120,49,-110,60");
    expect(url.searchParams.get("lat")).toBe("53.5000");
    expect(url.searchParams.get("lon")).toBe("-113.5000");
  });

  it("falls back to Nominatim when Photon fails", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(
        json([
          {
            place_id: 7,
            lat: "51.0447",
            lon: "-114.0719",
            name: "Calgary",
            display_name: "Calgary, Alberta, Canada",
            type: "city",
            address: { city: "Calgary", state: "Alberta" },
          },
        ]),
      );

    const res = await searchAlbertaLocations("Calgary");
    expect(res.degraded).toBe(false);
    expect(res.places).toHaveLength(1);
    expect(res.places[0].name).toBe("Calgary");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("nominatim.openstreetmap.org");
  });

  it("marks degraded when both providers fail", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const res = await searchAlbertaLocations("Calgary");
    expect(res).toEqual({ places: [], degraded: true });
  });
});
