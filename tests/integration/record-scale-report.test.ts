import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ sql: () => dbMock }));

import { recordScaleReport } from "@/lib/record-scale-report";

describe("recordScaleReport", () => {
  beforeEach(() => dbMock.mockReset());

  it("refuses a visitor's report about another scale right after one elsewhere", async () => {
    dbMock.mockResolvedValueOnce([{ "?column?": 1 }]);
    const result = await recordScaleReport({
      scaleId: "airdrie-vis",
      status: "closed",
      source: "manual",
      clientHash: "h1",
    });
    expect(result).toEqual({ status: "elsewhere" });
    expect(dbMock).toHaveBeenCalledTimes(1);
  });

  it("records when the visitor hasn't reported another scale recently", async () => {
    dbMock.mockResolvedValue([]);
    const result = await recordScaleReport({
      scaleId: "airdrie-vis",
      status: "closed",
      source: "manual",
      clientHash: "h1",
    });
    expect(result).toEqual({ status: "recorded" });
  });

  it("doesn't apply the check to posts", async () => {
    dbMock.mockResolvedValue([]);
    await recordScaleReport({ scaleId: "airdrie-vis", status: "open", source: "facebook", postUrl: "https://x/1" });
    expect(dbMock).toHaveBeenCalledTimes(2);
  });
});
