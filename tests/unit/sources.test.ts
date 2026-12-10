import { describe, expect, it } from "vitest";
import {
  MAIN_GROUP,
  SOURCES,
  facebookLinkFor,
  shouldPollSource,
  sourceLinkFor,
} from "@/lib/ingest/sources";

const SOURCE = MAIN_GROUP.id;

describe("SOURCES registry", () => {
  it("has unique source ids and covers every requested public platform", () => {
    const ids = SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    const platforms = new Set(SOURCES.filter((s) => s.enabled).map((s) => s.platform));
    expect(platforms).toEqual(
      new Set(["facebook", "reddit", "x", "instagram", "threads", "bluesky", "tiktok"]),
    );
  });

  it("includes both public Facebook groups and all four requested subreddits", () => {
    const fbUrls = SOURCES.filter((s) => s.kind === "facebook-group").map((s) => s.groupUrl);
    expect(fbUrls).toEqual([
      "https://www.facebook.com/groups/976539117196331/",
      "https://www.facebook.com/groups/1431602617086496/",
    ]);

    const subreddits = SOURCES.filter((s) => s.kind === "reddit-subreddit-search").map((s) => s.subreddit);
    expect(subreddits).toEqual(["Calgary", "Alberta", "Edmonton", "Truckers"]);
  });
});

describe("shouldPollSource", () => {
  it("respects enabled flag and everyPolls cadence", () => {
    const hourly = SOURCES.find((s) => s.id === "fb-alberta-dot-sting-locations")!;
    const everyTwo = SOURCES.find((s) => s.id === "ig-hashtag-albertadot")!;
    const everyFour = SOURCES.find((s) => s.id === "tiktok-alberta-dot")!;

    expect([0, 1, 2, 3, 4].map((i) => shouldPollSource(hourly, i))).toEqual([true, true, true, true, true]);
    expect([0, 1, 2, 3, 4].map((i) => shouldPollSource(everyTwo, i))).toEqual([true, false, true, false, true]);
    expect([0, 1, 2, 3, 4].map((i) => shouldPollSource(everyFour, i))).toEqual([true, false, false, false, true]);
    expect(shouldPollSource({ ...hourly, enabled: false }, 0)).toBe(false);
  });
});

describe("sourceLinkFor", () => {
  it("uses the stored post link with platform metadata", () => {
    expect(sourceLinkFor("reddit-calgary", "t3_abc", "https://www.reddit.com/r/Calgary/comments/abc/dot/")).toEqual({
      href: "https://www.reddit.com/r/Calgary/comments/abc/dot/",
      kind: "post",
      platform: "reddit",
      platformLabel: "Reddit",
    });

    expect(sourceLinkFor("x-alberta-dot", "123", "https://x.com/driver/status/123")).toEqual({
      href: "https://x.com/driver/status/123",
      kind: "post",
      platform: "x",
      platformLabel: "X",
    });
  });

  it("falls back to the subreddit when a Reddit row has no post_url", () => {
    expect(sourceLinkFor("reddit-edmonton", "t3_xyz", null)).toEqual({
      href: "https://www.reddit.com/r/Edmonton/",
      kind: "group",
      platform: "reddit",
      platformLabel: "Reddit",
    });
  });

  it("returns null for search-only platforms with no post_url", () => {
    expect(sourceLinkFor("x-alberta-dot", "123", null)).toBeNull();
    expect(sourceLinkFor("tiktok-alberta-dot", "123", null)).toBeNull();
  });
});

describe("facebookLinkFor", () => {
  it("uses the stored post link", () => {
    expect(facebookLinkFor(SOURCE, "123", "https://www.facebook.com/groups/1/posts/9/")).toEqual({
      href: "https://www.facebook.com/groups/1/posts/9/",
      kind: "post",
    });
  });
  it("rebuilds a post link from a numeric id when none was stored", () => {
    expect(facebookLinkFor(SOURCE, "4242", null)).toEqual({
      href: `${MAIN_GROUP.groupUrl}posts/4242/`,
      kind: "post",
    });
  });
  it("falls back to the group when the post id isn't numeric", () => {
    expect(facebookLinkFor(SOURCE, "abc:def", null)).toEqual({ href: MAIN_GROUP.groupUrl, kind: "group" });
  });
  it("has no link for sightings that never came from Facebook", () => {
    expect(facebookLinkFor(null, null, null)).toBeNull();
    expect(facebookLinkFor("unknown-source", "1", null)).toBeNull();
  });
});
