import { afterEach, describe, expect, it, vi } from "vitest";
import { withFallback } from "@/lib/fallback";

describe("withFallback", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns the query result when it succeeds", async () => {
    expect(await withFallback("ok", [], async () => [1, 2])).toEqual({ data: [1, 2], failed: false });
  });

  it("logs and returns the fallback when the query throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("column p.post_url does not exist");
    const result = await withFallback("sightings", [] as number[], async () => {
      throw boom;
    });
    expect(result).toEqual({ data: [], failed: true });
    expect(log).toHaveBeenCalledWith("[db] sightings failed", boom);
  });
});
