import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractPostsInPage, parseFacebookTime } from "@/lib/ingest/facebook-playwright";

const NOW = Date.parse("2026-12-09T18:00:00Z");
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe("parseFacebookTime", () => {
  it.each([
    ["Just now", 0],
    ["12m", 12],
    ["5 mins", 5],
    ["3 hrs", 180],
    ["1h", 60],
    ["2d", 2880],
    ["Yesterday at 3:10 PM", 1440],
  ])("reads %s", (text, minutes) => expect(parseFacebookTime(text, null, NOW)).toBe(minsAgo(minutes)));

  it("falls back to the aria-label", () => expect(parseFacebookTime("", "45m", NOW)).toBe(minsAgo(45)));
  it("returns null for absolute dates", () =>
    expect(parseFacebookTime("December 8 at 9:15 AM", null, NOW)).toBeNull());
});

// Runs the in-page extractor against saved group-feed markup in real Chromium.
// Needs CHROMIUM_PATH (any local Chrome/Chromium); skipped otherwise.
describe.skipIf(!process.env.CHROMIUM_PATH)("extractPostsInPage", () => {
  it("finds post IDs, text and times, and skips comments", async () => {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
      const page = await browser.newPage();
      await page.setContent(readFileSync("tests/fixtures/group-feed.html", "utf8"));
      const posts = await page.evaluate(extractPostsInPage, "976539117196331");
      expect(posts.map((p) => p.id)).toEqual(["111222333", "444555666"]);
      expect(posts[0].text).toContain("Glenmore east of Stoney");
      expect(posts[0].timeText).toBe("12m");
      expect(posts[1].text).toBe("Scales open Hwy 2 SB at Leduc");
      expect(posts[1].permalink).toBe("https://www.facebook.com/groups/976539117196331/posts/444555666/");
    } finally {
      await browser.close();
    }
  });
});
