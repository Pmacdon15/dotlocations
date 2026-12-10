import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ sql: () => query }));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => {}),
}));

import { GET } from "@/app/sightings.kml/route";

const NOW = new Date("2026-12-10T12:00:00Z");
const row = (overrides: Record<string, unknown>) => ({
  id: "s1",
  lat: "53.5",
  lng: "-113.5",
  label: "Hwy 2 at Leduc",
  road: "Hwy 2",
  direction: "NB",
  low_confidence: false,
  first_reported_at: "2026-12-10T11:00:00Z",
  last_confirmed_at: "2026-12-10T11:30:00Z",
  confirmation_count: 2,
  not_there_votes: 0,
  post_url: null,
  post_source_id: null,
  post_id: null,
  ...overrides,
});

describe("GET /sightings.kml", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    query.mockReset();
    vi.restoreAllMocks();
  });

  it("serves current sightings from the database as KML", async () => {
    query.mockResolvedValue([
      row({}),
      row({ id: "s2", label: "Old & <stale>", last_confirmed_at: "2026-12-10T06:00:00Z" }),
      row({ id: "s3", label: "Long gone", last_confirmed_at: "2026-12-09T10:00:00Z" }),
    ]);

    const res = await GET();
    const kml = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/vnd.google-earth.kml+xml");
    expect(kml).toContain("Hwy 2 at Leduc");
    expect(kml).toContain("(unconfirmed) Old &amp; &lt;stale&gt;");
    expect(kml).not.toContain("Long gone");
  });

  it("answers 503 when the database query fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValue(new Error("neon down"));

    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
  });
});
