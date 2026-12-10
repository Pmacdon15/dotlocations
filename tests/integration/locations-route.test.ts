import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => {}),
}));

import { GET } from "@/app/api/locations/route";

const fetchMock = vi.fn<typeof fetch>();
const call = (query: string) => GET(new NextRequest(`https://dotlocations.test/api/locations?${query}`));

const photonHit = {
  type: "FeatureCollection",
  features: [
    {
      geometry: { type: "Point", coordinates: [-113.4938, 53.5461] },
      properties: { name: "Edmonton", state: "Alberta", countrycode: "CA", osm_key: "place", osm_value: "city" },
    },
  ],
};

describe("GET /api/locations", () => {
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("returns no places for a too-short query without calling upstream", async () => {
    vi.stubGlobal("fetch", fetchMock);
    const res = await call("q=a");
    expect(await res.json()).toEqual({ places: [], degraded: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("searches Photon, biases to an Alberta location and caches the answer", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(photonHit));
    vi.stubGlobal("fetch", fetchMock);

    const res = await call("q=edmonton&lat=53.5&lng=-113.5");
    const body = await res.json();

    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(body.degraded).toBe(false);
    expect(body.places.length).toBeGreaterThan(0);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.hostname).toBe("photon.komoot.io");
    expect(url.searchParams.get("lat")).toBe("53.5000");
  });

  it("falls back to Nominatim when Photon fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("photon down")).mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetchMock);

    const res = await call("q=calgary");
    expect(await res.json()).toEqual({ places: [], degraded: false });
    expect(new URL(String(fetchMock.mock.calls[1][0])).hostname).toBe("nominatim.openstreetmap.org");
  });

  it("reports a degraded, uncached answer when both providers fail", async () => {
    fetchMock.mockResolvedValue(new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await call("q=red deer");
    expect(await res.json()).toEqual({ places: [], degraded: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
