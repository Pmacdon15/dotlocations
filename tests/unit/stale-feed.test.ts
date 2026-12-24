import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({ captureMessage: vi.fn(), flush: vi.fn(async () => true) }));
vi.mock("@sentry/nextjs", () => sentry);

const dbMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ sql: () => dbMock }));

import {
  recordFeedCheck,
  STALE_ALERT_AFTER_MS,
  STALE_ALERT_AFTER_POLLS,
  STALE_FEED_TAG,
} from "@/lib/ingest/stale-feed";

const NOW = new Date("2026-12-24T18:00:00Z");
const newestKnown = "2026-12-24T17:00:00.000Z";
const oldCheck = { old: true, newest: "2026-12-20T12:00:00.000Z", newestKnown };
const queryText = (call: unknown[]) => (call[0] as TemplateStringsArray).join("?");

describe("recordFeedCheck", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    dbMock.mockReset();
    sentry.captureMessage.mockReset();
    sentry.flush.mockClear();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const staleRow = (forMs: number, polls: number) => {
    dbMock.mockResolvedValueOnce([{ stale_since: new Date(NOW.getTime() - forMs), stale_polls: polls }]);
  };

  it("clears the record when the read is current", async () => {
    dbMock.mockResolvedValueOnce([{ stale_polls: 5 }]);
    await recordFeedCheck("fb-test", { old: false, newest: newestKnown, newestKnown });
    expect(queryText(dbMock.mock.calls[0])).toContain("delete from feed_staleness");
    expect(dbMock.mock.calls[0]).toContain("fb-test");
    expect(console.info).toHaveBeenCalledWith("[poll] fb-test: current again after 5 old polls");
    expect(sentry.captureMessage).not.toHaveBeenCalled();
  });

  it("says nothing when a current read had nothing to clear", async () => {
    dbMock.mockResolvedValueOnce([]);
    await recordFeedCheck("fb-test", { old: false, newest: newestKnown, newestKnown });
    expect(console.info).not.toHaveBeenCalled();
  });

  it("counts an old read without alerting at first", async () => {
    staleRow(0, 1);
    await recordFeedCheck("fb-test", oldCheck);
    expect(queryText(dbMock.mock.calls[0])).toContain("insert into feed_staleness");
    expect(dbMock.mock.calls[0]).toEqual(expect.arrayContaining(["fb-test", oldCheck.newest, newestKnown]));
    expect(sentry.captureMessage).not.toHaveBeenCalled();
  });

  it("waits for both the time and the number of polls", async () => {
    staleRow(STALE_ALERT_AFTER_MS + 60_000, STALE_ALERT_AFTER_POLLS - 1);
    await recordFeedCheck("fb-test", oldCheck);
    staleRow(STALE_ALERT_AFTER_MS - 60_000, STALE_ALERT_AFTER_POLLS + 3);
    await recordFeedCheck("fb-test", oldCheck);
    expect(sentry.captureMessage).not.toHaveBeenCalled();
  });

  it("alerts Sentry once a source has stayed old long enough", async () => {
    staleRow(STALE_ALERT_AFTER_MS, STALE_ALERT_AFTER_POLLS);
    await recordFeedCheck("fb-test", oldCheck);
    expect(sentry.captureMessage).toHaveBeenCalledExactlyOnceWith("Facebook keeps returning an old copy of fb-test", {
      level: "error",
      fingerprint: ["stale-feed", "fb-test"],
      tags: { [STALE_FEED_TAG]: "true", source_id: "fb-test" },
      extra: {
        newestReturned: oldCheck.newest,
        newestAlreadySaved: newestKnown,
        staleSince: new Date(NOW.getTime() - STALE_ALERT_AFTER_MS).toISOString(),
        stalePolls: STALE_ALERT_AFTER_POLLS,
      },
    });
    expect(sentry.flush).toHaveBeenCalled();
  });

  it("never throws when the database or Sentry fails", async () => {
    dbMock.mockRejectedValueOnce(new Error("no table"));
    await expect(recordFeedCheck("fb-test", oldCheck)).resolves.toBeUndefined();
    dbMock.mockResolvedValueOnce([]);
    await expect(recordFeedCheck("fb-test", oldCheck)).resolves.toBeUndefined();
    staleRow(STALE_ALERT_AFTER_MS, STALE_ALERT_AFTER_POLLS);
    sentry.captureMessage.mockImplementationOnce(() => {
      throw new Error("sentry down");
    });
    await expect(recordFeedCheck("fb-test", oldCheck)).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith("[poll] fb-test: saving the feed check failed", expect.any(Error));
    expect(console.warn).toHaveBeenCalledWith(
      "[poll] fb-test: reporting the old copy to Sentry failed",
      expect.any(Error),
    );
  });
});
