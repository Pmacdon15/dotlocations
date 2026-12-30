import { describe, expect, it } from "vitest";
import {
  accountErrorMessage,
  isAccountErrorStatus,
  isAccountWideError,
  ScrapeCreatorsAccountError,
} from "@/lib/ingest/account-error";

describe("ScrapeCreators account errors", () => {
  it("covers 401, 402 and 403 only", () => {
    expect([400, 401, 402, 403, 404, 429, 500].filter(isAccountErrorStatus)).toEqual([401, 402, 403]);
  });

  it("is fatal, so the workflow doesn't retry the step", () => {
    const err = new ScrapeCreatorsAccountError(402);
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({
      name: "ScrapeCreatorsAccountError",
      message: "ScrapeCreators out of credits (402)",
      status: 402,
      fatal: true,
    });
  });

  it("names an unknown status generically", () => {
    expect(accountErrorMessage(418)).toBe("ScrapeCreators account error (418)");
  });

  it("stops the poll for a rejected key or no credits, even after the error is rebuilt", () => {
    expect(isAccountWideError(new ScrapeCreatorsAccountError(401))).toBe(true);
    expect(isAccountWideError(new ScrapeCreatorsAccountError(402))).toBe(true);
    expect(isAccountWideError(new Error("Step failed: ScrapeCreators out of credits (402)"))).toBe(true);
    expect(isAccountWideError("ScrapeCreators out of credits (402)")).toBe(true);
  });

  it("keeps polling the other sources after access denied or any other error", () => {
    expect(isAccountWideError(new ScrapeCreatorsAccountError(403))).toBe(false);
    expect(isAccountWideError(new Error("ScrapeCreators 500: busy"))).toBe(false);
    expect(isAccountWideError(undefined)).toBe(false);
  });
});
