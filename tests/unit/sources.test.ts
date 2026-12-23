import { describe, expect, it } from "vitest";
import {
  albertaHour,
  DEFAULT_MIN_CONFIDENCE,
  enabledFacebookGroups,
  enabledSources,
  enabledSourcesByPlatform,
  facebookLinkFor,
  isAcceptedSighting,
  isPollHour,
  MAIN_GROUP,
  SOURCES,
  type Source,
  shouldPollSource,
  sourceBrowseUrl,
  sourceById,
  sourceLinkFor,
} from "@/lib/ingest/sources";

const SOURCE = MAIN_GROUP.id;

describe("SOURCES registry", () => {
  it("has unique source ids and covers every requested public platform", () => {
    const ids = SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    const platforms = new Set(SOURCES.filter((s) => s.enabled).map((s) => s.platform));
    expect(platforms).toEqual(new Set(["facebook", "reddit", "x", "instagram", "threads", "tiktok"]));
  });

  it("includes both public Facebook groups and all four requested subreddits", () => {
    const fbUrls = enabledFacebookGroups().map((s) => s.groupUrl);
    expect(fbUrls).toEqual([
      "https://www.facebook.com/groups/976539117196331/",
      "https://www.facebook.com/groups/1431602617086496/",
    ]);

    const subreddits = SOURCES.filter((s) => s.kind === "reddit-subreddit-search").map((s) => s.subreddit);
    expect(subreddits).toEqual(["Calgary", "Alberta", "Edmonton", "Truckers"]);
  });
});

describe("shouldPollSource", () => {
  const hourly = SOURCES.find((s) => s.id === "fb-alberta-dot-sting-locations")!;
  const everyTwo = SOURCES.find((s) => s.id === "ig-hashtag-yyctraffic")!;
  const everyFour = SOURCES.find((s) => s.id === "tiktok-alberta-dot")!;
  const polledAt = (source: Source) =>
    Array.from({ length: 24 }, (_, h) => h).filter((h) => shouldPollSource(source, h));

  it("keeps each source's daytime cadence and polls every source at 10 pm and 2 am", () => {
    expect(polledAt(hourly)).toEqual([2, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 22]);
    expect(polledAt(everyTwo)).toEqual([2, 6, 8, 10, 12, 14, 16, 18, 22]);
    expect(polledAt(everyFour)).toEqual([2, 8, 12, 16, 22]);
  });

  it("polls only the top-priority sources at half past", () => {
    const daytime = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
    const halfPastAt = (source: Source) =>
      Array.from({ length: 24 }, (_, h) => h).filter((h) => shouldPollSource(source, h, true));
    expect(halfPastAt(hourly)).toEqual(daytime);
    expect(halfPastAt(everyTwo)).toEqual([]);
    expect(halfPastAt(everyFour)).toEqual([]);
  });

  it("never polls a disabled source", () => {
    expect(polledAt({ ...hourly, enabled: false })).toEqual([]);
  });
});

describe("Alberta poll schedule", () => {
  it("reads the Alberta hour in winter and summer time", () => {
    expect(albertaHour(new Date("2025-12-10T13:00:00Z"))).toBe(6);
    expect(albertaHour(new Date("2026-07-10T12:00:00Z"))).toBe(6);
    expect(albertaHour(new Date("2026-07-10T06:00:00Z"))).toBe(0);
  });

  it("polls hourly 6 am–6 pm and at 10 pm and 2 am", () => {
    expect(Array.from({ length: 24 }, (_, h) => h).filter((h) => isPollHour(h))).toEqual([
      2, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 22,
    ]);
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

describe("SOURCES config (per-source settings)", () => {
  it("has unique ids", () => {
    expect(new Set(SOURCES.map((s) => s.id)).size).toBe(SOURCES.length);
  });

  it("uses https Facebook group URLs ending in a slash, so post links resolve under them", () => {
    for (const s of SOURCES) {
      if (s.kind === "facebook-group") expect(s.groupUrl).toMatch(/^https:\/\/www\.facebook\.com\/groups\/\d+\/$/);
    }
  });

  it("keeps sane per-source settings", () => {
    for (const s of SOURCES) {
      expect(s.postsPerPoll).toBeGreaterThan(0);
      expect(s.postsPerPoll).toBeLessThanOrEqual(30);
      const bar = s.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
      expect(bar).toBeGreaterThanOrEqual(0);
      expect(bar).toBeLessThanOrEqual(1);
    }
  });

  it("explains every disabled source", () => {
    for (const s of SOURCES.filter((s) => !s.enabled)) expect(s.note).toBeTruthy();
  });

  it("keeps the private Facebook groups disabled", () => {
    for (const id of [
      "fb-alberta-dot-photo-radar-watch",
      "fb-western-canada-dot-watch",
      "fb-southern-alberta-dot-sightings",
    ]) {
      expect(sourceById(id)?.enabled).toBe(false);
    }
  });

  it("links people to both public Facebook groups", () => {
    expect(enabledFacebookGroups().map((s) => s.id)).toEqual(["fb-alberta-dot-sting-locations", "fb-ask-the-dot"]);
  });
});

describe("enabledSources and sourceById", () => {
  const list: Source[] = [
    { ...MAIN_GROUP, id: "a", enabled: true },
    { ...MAIN_GROUP, id: "b", enabled: false },
  ];
  it("keeps only enabled sources", () => expect(enabledSources(list).map((s) => s.id)).toEqual(["a"]));
  it("finds a source by id, disabled or not", () => {
    expect(sourceById("b", list)?.id).toBe("b");
    expect(sourceById("zzz", list)).toBeUndefined();
    expect(sourceById(null, list)).toBeUndefined();
  });
  it("never polls a disabled source", () => {
    for (const s of SOURCES.filter((s) => !s.enabled)) expect(shouldPollSource(s, 8)).toBe(false);
  });
});

describe("facebookLinkFor with several groups", () => {
  it("rebuilds post links under the post's own group", () => {
    const ask = SOURCES.find((s) => s.id === "fb-ask-the-dot");
    if (ask?.kind !== "facebook-group") throw new Error("Ask the D.O.T. missing");
    expect(facebookLinkFor(ask.id, "77", null)).toEqual({ href: `${ask.groupUrl}posts/77/`, kind: "post" });
    expect(facebookLinkFor(ask.id, null, null)).toEqual({ href: ask.groupUrl, kind: "group" });
  });
});

describe("isAcceptedSighting", () => {
  const strict = { minConfidence: 0.6 };
  it("rejects anything the parser says isn't a sighting", () =>
    expect(isAcceptedSighting({ is_dot_sighting: false, confidence: 1 }, strict)).toBe(false));
  it("applies the source's own bar", () => {
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: 0.5 }, strict)).toBe(false);
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: 0.6 }, strict)).toBe(true);
  });
  it("uses the default bar for an unknown source or one without its own", () => {
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: DEFAULT_MIN_CONFIDENCE }, undefined)).toBe(true);
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: 0.39 }, MAIN_GROUP)).toBe(false);
  });
  it("holds Ask the D.O.T. to a stricter bar than the sightings group", () => {
    expect(sourceById("fb-ask-the-dot")?.minConfidence).toBeGreaterThan(
      MAIN_GROUP.minConfidence ?? DEFAULT_MIN_CONFIDENCE,
    );
  });
});

describe("sourceBrowseUrl", () => {
  it("builds a valid https URL for every configured source", () => {
    for (const source of SOURCES) {
      const url = new URL(sourceBrowseUrl(source));
      expect(url.protocol).toBe("https:");
    }
  });

  it("produces the expected platform-specific destinations", () => {
    expect(sourceBrowseUrl(sourceById("fb-alberta-dot-sting-locations")!)).toBe(
      "https://www.facebook.com/groups/976539117196331/",
    );

    const reddit = new URL(sourceBrowseUrl(sourceById("reddit-calgary")!));
    expect(reddit.origin).toBe("https://www.reddit.com");
    expect(reddit.pathname).toBe("/r/Calgary/search/");
    expect(reddit.searchParams.get("restrict_sr")).toBe("1");
    expect(reddit.searchParams.get("sort")).toBe("new");
    expect(reddit.searchParams.get("q")).toContain("DOT");

    const x = new URL(sourceBrowseUrl(sourceById("x-alberta-dot")!));
    expect(x.origin).toBe("https://x.com");
    expect(x.pathname).toBe("/search");
    expect(x.searchParams.get("f")).toBe("live");
    expect(x.searchParams.get("q")).toContain("Alberta DOT");

    expect(sourceBrowseUrl(sourceById("ig-hashtag-yyctraffic")!)).toBe(
      "https://www.instagram.com/explore/tags/YYCtraffic/",
    );

    const threads = new URL(sourceBrowseUrl(sourceById("threads-alberta-dot")!));
    expect(threads.origin).toBe("https://www.threads.com");
    expect(threads.pathname).toBe("/search");
    expect(threads.searchParams.get("q")).toBe("Alberta DOT");

    const bsky = new URL(sourceBrowseUrl(sourceById("bsky-alberta-dot")!));
    expect(bsky.origin).toBe("https://bsky.app");
    expect(bsky.pathname).toBe("/search");
    expect(bsky.searchParams.get("q")).not.toContain("site:");

    const tiktok = new URL(sourceBrowseUrl(sourceById("tiktok-alberta-dot")!));
    expect(tiktok.origin).toBe("https://www.tiktok.com");
    expect(tiktok.pathname).toBe("/search");
    expect(tiktok.searchParams.get("q")).toBe("Alberta DOT");
  });
});

describe("enabledSourcesByPlatform", () => {
  it("groups only enabled sources by platform in priority order with concise labels", () => {
    const groups = enabledSourcesByPlatform();
    expect(groups.map((g) => g.platform)).toEqual(["facebook", "reddit", "x", "instagram", "threads", "tiktok"]);

    const allGroupedIds = groups.flatMap((g) => g.sources.map((s) => s.id));
    expect(allGroupedIds.length).toBe(enabledSources().length);
    expect(new Set(allGroupedIds)).toEqual(new Set(enabledSources().map((s) => s.id)));

    const fb = groups.find((g) => g.platform === "facebook")!;
    expect(fb.sources.map((s) => s.label)).toEqual(["Alberta DOT Sting Locations", "Ask the D.O.T."]);

    const ig = groups.find((g) => g.platform === "instagram")!;
    expect(ig.sources.map((s) => s.label)).toEqual(["#YYCtraffic", "#YEGtraffic"]);

    const threads = groups.find((g) => g.platform === "threads")!;
    expect(threads.sources.map((s) => s.label)).toEqual(["Alberta DOT", "DOT sting", "#YYCtraffic", "#YEGtraffic"]);
  });
});
