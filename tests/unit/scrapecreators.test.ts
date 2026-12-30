import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordFeedCheck = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ingest/stale-feed", () => ({ recordFeedCheck }));
const sentry = vi.hoisted(() => ({ captureException: vi.fn(), flush: vi.fn(async () => true) }));
vi.mock("@sentry/nextjs", () => sentry);

import { ScrapeCreatorsAccountError } from "@/lib/ingest/account-error";

import {
  extractGoogleSnippetDate,
  fetchBlueskySearchPosts,
  fetchGroupPosts,
  fetchInstagramHashtagPosts,
  fetchRedditSubredditSearch,
  fetchSourcePosts,
  fetchThreadsSearchPosts,
  fetchTikTokSearchPosts,
  fetchXSearchPosts,
  STALE_RETRIES,
  STALE_RETRY_DELAYS_MS,
  safeFacebookUrl,
  safePostUrl,
  toBlueskyPost,
  toGroupPost,
  toInstagramPost,
  toRedditComment,
  toRedditPost,
  toThreadsPost,
  toTikTokPost,
  toTwitterPost,
} from "@/lib/ingest/scrapecreators";
import { SOURCES } from "@/lib/ingest/sources";

const GROUP = "https://www.facebook.com/groups/976539117196331/";
const NOW = Date.parse("2026-12-09T18:00:00Z");

describe("toGroupPost", () => {
  it("maps id, text, time and link", () =>
    expect(
      toGroupPost({ id: 123, text: " Check stop on Hwy 2 ", publishTime: 1796840000, url: "https://fb/x" }),
    ).toEqual({
      id: "123",
      text: "Check stop on Hwy 2",
      postedAt: new Date(1796840000 * 1000).toISOString(),
      permalink: "https://fb/x",
    }));

  it("prefers permalink over url", () =>
    expect(toGroupPost({ id: "1", permalink: "https://fb/p", url: "https://fb/u" })?.permalink).toBe("https://fb/p"));

  it("accepts millisecond times", () =>
    expect(toGroupPost({ id: "1", publishTime: 1796840000123 })?.postedAt).toBe(new Date(1796840000123).toISOString()));

  it("leaves unknown times and empty text null", () =>
    expect(toGroupPost({ id: "1", text: "  ", publishTime: null })).toMatchObject({ text: null, postedAt: null }));

  it("drops posts without an id", () => expect(toGroupPost({ text: "hi" })).toBeNull());
});

describe("platform normalizers", () => {
  it("maps Reddit posts and comments and normalizes relative permalinks", () => {
    expect(
      toRedditPost({
        id: "t3_abc",
        title: "DOT check stop on Deerfoot SB",
        selftext: "Just south of Glenmore",
        permalink: "/r/Calgary/comments/abc/dot_check_stop/",
        created_at_iso: "2026-12-09T17:30:00.000Z",
      }),
    ).toEqual({
      id: "t3_abc",
      text: "DOT check stop on Deerfoot SB\n\nJust south of Glenmore",
      postedAt: "2026-12-09T17:30:00.000Z",
      permalink: "https://www.reddit.com/r/Calgary/comments/abc/dot_check_stop/",
    });

    expect(
      toRedditComment({
        id: "t1_xyz",
        body: "Saw CVSE pulling trucks over on Stoney NB",
        permalink: "/r/Calgary/comments/abc/thread/xyz/",
        created_at_iso: "2026-12-09T17:45:00.000Z",
        post: { title: "Daily Calgary Traffic Thread" },
      }),
    ).toEqual({
      id: "t1_xyz",
      text: "Daily Calgary Traffic Thread\n\nSaw CVSE pulling trucks over on Stoney NB",
      postedAt: "2026-12-09T17:45:00.000Z",
      permalink: "https://www.reddit.com/r/Calgary/comments/abc/thread/xyz/",
    });
  });

  it("maps X/Twitter posts including RFC 2822 created_at", () => {
    expect(
      toTwitterPost({
        rest_id: "2105732089685348719",
        url: "https://x.com/driver/status/2105732089685348719",
        legacy: {
          created_at: "Wed Dec 09 17:00:00 +0000 2026",
          full_text: "Alberta DOT sting on QE2 SB north of Airdrie",
        },
      }),
    ).toEqual({
      id: "2105732089685348719",
      text: "Alberta DOT sting on QE2 SB north of Airdrie",
      postedAt: "2026-12-09T17:00:00.000Z",
      permalink: "https://x.com/driver/status/2105732089685348719",
    });
  });

  it("maps Instagram posts with fallback permalink from shortcode", () => {
    expect(
      toInstagramPost({
        id: "3714950709444987377",
        shortcode: "DOOJ_zSjcnx",
        caption: "DOT blitz on Yellowhead EB #AlbertaDOT",
        taken_at: 1796839200,
      }),
    ).toEqual({
      id: "3714950709444987377",
      text: "DOT blitz on Yellowhead EB #AlbertaDOT",
      postedAt: new Date(1796839200 * 1000).toISOString(),
      permalink: "https://www.instagram.com/p/DOOJ_zSjcnx/",
    });
  });

  it("maps Threads posts from caption or text_fragments and builds threads.com URL", () => {
    expect(
      toThreadsPost({
        id: "3623717915788120086_123",
        code: "DJKCD7AxRAW",
        user: { username: "yycdriver" },
        taken_at: 1796839200,
        text_post_app_info: {
          text_fragments: {
            fragments: [{ plaintext: "DOT sting on Glenmore WB before Stoney" }],
          },
        },
      }),
    ).toEqual({
      id: "3623717915788120086_123",
      text: "DOT sting on Glenmore WB before Stoney",
      postedAt: new Date(1796839200 * 1000).toISOString(),
      permalink: "https://www.threads.com/@yycdriver/post/DJKCD7AxRAW",
    });
  });

  it("maps Bluesky Google results and ignores non-post Bluesky URLs", () => {
    expect(
      toBlueskyPost(
        {
          url: "https://bsky.app/profile/trucker.bsky.social/post/3lqdfq7fkvm2g?utm=1",
          title: "Alberta trucker on Bluesky",
          description: "2 hours ago — DOT sting on Henday WB near 170 St #YEGtraffic",
        },
        NOW,
      ),
    ).toEqual({
      id: "trucker.bsky.social/3lqdfq7fkvm2g",
      text: "Alberta trucker on Bluesky\n2 hours ago — DOT sting on Henday WB near 170 St #YEGtraffic",
      postedAt: "2026-12-09T16:00:00.000Z",
      permalink: "https://bsky.app/profile/trucker.bsky.social/post/3lqdfq7fkvm2g",
    });

    expect(
      toBlueskyPost({ url: "https://bsky.app/profile/trucker.bsky.social", description: "profile" }, NOW),
    ).toBeNull();
    expect(toBlueskyPost({ url: "https://example.com/profile/a/post/b", description: "other" }, NOW)).toBeNull();
  });

  it("extracts relative and absolute dates from Google snippets", () => {
    expect(extractGoogleSnippetDate("45 mins ago · check stop on Hwy 2", NOW)).toBe("2026-12-09T17:15:00.000Z");
    expect(extractGoogleSnippetDate("Dec 9, 2026 — DOT scales open", NOW)).toBe(
      new Date(Date.parse("Dec 9, 2026")).toISOString(),
    );
    expect(extractGoogleSnippetDate("No timestamp here", NOW)).toBeNull();
  });

  it("maps TikTok aweme items with clean permalinks", () => {
    expect(
      toTikTokPost({
        aweme_id: "7334621391758642478",
        desc: "Alberta DOT blitz on Hwy 2 near Leduc #AlbertaDOT",
        create_time: 1796839200,
        author: { unique_id: "abtrucker" },
      }),
    ).toEqual({
      id: "7334621391758642478",
      text: "Alberta DOT blitz on Hwy 2 near Leduc #AlbertaDOT",
      postedAt: new Date(1796839200 * 1000).toISOString(),
      permalink: "https://www.tiktok.com/@abtrucker/video/7334621391758642478",
    });

    expect(
      toTikTokPost({
        aweme_id: "999",
        desc: "Scales open",
        share_url: "https://www.tiktok.com/@user/video/999?is_from_webapp=1",
      })?.permalink,
    ).toBe("https://www.tiktok.com/@user/video/999");
  });
});

describe("ScrapeCreators HTTP fetchers", () => {
  const fetchMock = vi.fn();
  const page = (ids: number[], cursor: string | null) =>
    new Response(JSON.stringify({ success: true, posts: ids.map((id) => ({ id, text: `post ${id}` })), cursor }));

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("SCRAPECREATORS_API_KEY", "test-key");
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("pages Facebook group posts with the cursor until it has maxPosts", async () => {
    fetchMock
      .mockResolvedValueOnce(page([1, 2, 3], "c1"))
      .mockResolvedValueOnce(page([4, 5, 6], "c2"))
      .mockResolvedValueOnce(page([7, 8, 9], "c3"));

    const posts = await fetchGroupPosts(GROUP, { maxPosts: 5 });

    expect(posts.map((p) => p.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [firstUrl, init] = fetchMock.mock.calls[0];
    const first = new URL(firstUrl);
    expect(first.origin + first.pathname).toBe("https://api.scrapecreators.com/v1/facebook/group/posts");
    expect(first.searchParams.get("url")).toBe(GROUP);
    expect(first.searchParams.get("sort_by")).toBe("CHRONOLOGICAL");
    expect(first.searchParams.has("cursor")).toBe(false);
    expect(init.headers["x-api-key"]).toBe("test-key");
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get("cursor")).toBe("c1");
  });

  it("stops when there is no next cursor and skips repeats", async () => {
    fetchMock.mockResolvedValueOnce(page([1, 2], "c1")).mockResolvedValueOnce(page([2, 3], null));
    const posts = await fetchGroupPosts(GROUP, { maxPosts: 10 });
    expect(posts.map((p) => p.id)).toEqual(["1", "2", "3"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops when the cursor repeats", async () => {
    fetchMock.mockResolvedValueOnce(page([1], "same")).mockResolvedValueOnce(page([2], "same"));
    await fetchGroupPosts(GROUP, { maxPosts: 10 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws with the status and body on an API error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("busy", { status: 500 }));
    await expect(fetchGroupPosts(GROUP)).rejects.toThrow("ScrapeCreators 500: busy");
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  describe("account errors", () => {
    afterEach(() => {
      sentry.captureException.mockReset();
      sentry.flush.mockClear();
    });

    it("fails without retrying and tells Sentry when the account is out of credits", async () => {
      fetchMock.mockResolvedValueOnce(new Response('{"error":"out of credits"}', { status: 402 }));
      const err = await fetchGroupPosts(GROUP).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ScrapeCreatorsAccountError);
      expect(err).toMatchObject({ message: "ScrapeCreators out of credits (402)", status: 402, fatal: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sentry.captureException).toHaveBeenCalledTimes(1);
      const [reported, context] = sentry.captureException.mock.calls[0] as unknown as [
        unknown,
        { fingerprint: string[]; tags: Record<string, string>; extra: Record<string, string> },
      ];
      expect(reported).toBe(err);
      expect(context.fingerprint.slice(0, 2)).toEqual(["scrapecreators-account", "402"]);
      expect(context.fingerprint[2]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(context.tags).toEqual({ scrapecreators_status: "402" });
      expect(context.extra).toEqual({ endpoint: "/v1/facebook/group/posts", response: '{"error":"out of credits"}' });
      expect(sentry.flush).toHaveBeenCalled();
    });

    it("treats a rejected key and access denied the same way", async () => {
      fetchMock.mockResolvedValueOnce(new Response("bad key", { status: 401 }));
      await expect(fetchGroupPosts(GROUP)).rejects.toThrow("ScrapeCreators API key rejected (401)");
      fetchMock.mockResolvedValueOnce(new Response("nope", { status: 403 }));
      await expect(fetchGroupPosts(GROUP)).rejects.toThrow("ScrapeCreators access denied (403)");
      expect(sentry.captureException).toHaveBeenCalledTimes(2);
    });

    it("still throws the account error when Sentry fails", async () => {
      sentry.captureException.mockImplementationOnce(() => {
        throw new Error("sentry down");
      });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce(new Response("out of credits", { status: 402 }));
      await expect(fetchGroupPosts(GROUP)).rejects.toBeInstanceOf(ScrapeCreatorsAccountError);
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  it("throws without an API key", async () => {
    vi.stubEnv("SCRAPECREATORS_API_KEY", "");
    await expect(fetchGroupPosts(GROUP)).rejects.toThrow("SCRAPECREATORS_API_KEY is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("old copies of a group", () => {
    const OLD = 1797800000;
    const NEW = 1798040000;
    const newestKnown = new Date(NEW * 1000).toISOString();
    const dated = (posts: { id?: number; publishTime?: number }[], cursor: string | null = null) =>
      new Response(JSON.stringify({ success: true, posts, cursor }));
    const read = async (known: string | null = newestKnown) => {
      const result = fetchGroupPosts(GROUP, { maxPosts: 3, newestKnown: known, sourceId: "fb-test" });
      await vi.runAllTimersAsync();
      return (await result).map((p) => p.id);
    };

    beforeEach(() => {
      vi.useFakeTimers();
      recordFeedCheck.mockReset();
      vi.spyOn(console, "info").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("asks again until the list is current, then pages on from it", async () => {
      fetchMock
        .mockResolvedValueOnce(dated([{ id: 1, publishTime: OLD }], "old-cursor"))
        .mockResolvedValueOnce(dated([]))
        .mockResolvedValueOnce(dated([{ id: 9, publishTime: NEW }], "new-cursor"))
        .mockResolvedValueOnce(dated([{ id: 8, publishTime: OLD }]));
      expect(await read()).toEqual(["9", "8"]);
      const cursors = fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("cursor"));
      expect(cursors).toEqual([null, null, null, "new-cursor"]);
      expect(recordFeedCheck).toHaveBeenCalledExactlyOnceWith("fb-test", {
        old: false,
        newest: new Date(NEW * 1000).toISOString(),
        newestKnown,
      });
    });

    it("waits longer before each retry", async () => {
      fetchMock.mockImplementation(async () => dated([{ id: 1, publishTime: OLD }]));
      const result = fetchGroupPosts(GROUP, { maxPosts: 3, newestKnown, sourceId: "fb-test" });
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      for (const [i, delay] of STALE_RETRY_DELAYS_MS.entries()) {
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(fetchMock).toHaveBeenCalledTimes(1 + i);
        await vi.advanceTimersByTimeAsync(1);
        expect(fetchMock).toHaveBeenCalledTimes(2 + i);
      }
      await result;
      expect(STALE_RETRY_DELAYS_MS).toHaveLength(STALE_RETRIES);
    });

    it("keeps the newest of several old reads and records it as old", async () => {
      const LESS_OLD = OLD + 3600;
      fetchMock
        .mockResolvedValueOnce(dated([{ id: 1, publishTime: OLD }]))
        .mockResolvedValueOnce(dated([{ id: 2, publishTime: LESS_OLD }], "c2"))
        .mockResolvedValueOnce(dated([{ id: 3, publishTime: OLD }]))
        .mockResolvedValueOnce(dated([]))
        .mockResolvedValueOnce(dated([{ id: 4, publishTime: OLD }]));
      expect(await read()).toEqual(["2", "4"]);
      expect(fetchMock).toHaveBeenCalledTimes(2 + STALE_RETRIES);
      expect(recordFeedCheck).toHaveBeenCalledExactlyOnceWith("fb-test", {
        old: true,
        newest: new Date(LESS_OLD * 1000).toISOString(),
        newestKnown,
      });
    });

    it("records a list that stays empty as old", async () => {
      fetchMock.mockImplementation(async () => dated([]));
      expect(await read()).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(1 + STALE_RETRIES);
      expect(recordFeedCheck).toHaveBeenCalledExactlyOnceWith("fb-test", { old: true, newest: null, newestKnown });
    });

    it("prefers any posts over an empty first read", async () => {
      fetchMock
        .mockResolvedValueOnce(dated([]))
        .mockResolvedValueOnce(dated([{ id: 5 }]))
        .mockImplementation(async () => dated([]));
      expect(await read()).toEqual(["5"]);
    });

    it("keeps the first list when a retry errors", async () => {
      fetchMock
        .mockResolvedValueOnce(dated([{ id: 1, publishTime: OLD }]))
        .mockImplementation(async () => new Response("oops", { status: 500 }));
      expect(await read()).toEqual(["1"]);
    });

    it("reads once when the list is current, undated, or nothing is saved yet", async () => {
      fetchMock.mockResolvedValueOnce(dated([{ id: 1, publishTime: NEW }]));
      await read();
      fetchMock.mockResolvedValueOnce(dated([{ id: 1 }]));
      await read();
      fetchMock.mockResolvedValueOnce(dated([{ id: 1, publishTime: OLD }]));
      await read(null);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      // Only the dated, current list says anything about the feed.
      expect(recordFeedCheck).toHaveBeenCalledExactlyOnceWith("fb-test", {
        old: false,
        newest: newestKnown,
        newestKnown,
      });
    });

    it("logs posts dropped for having no id", async () => {
      fetchMock.mockResolvedValueOnce(dated([{ id: 1 }, {}]));
      await read();
      expect(console.warn).toHaveBeenCalledWith("[poll] fb-test: dropped 1 posts without an id");
    });
  });

  it("fetches Reddit subreddit search posts and comments", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          posts: [
            {
              id: "t3_1",
              title: "DOT on Deerfoot",
              permalink: "/r/Calgary/comments/1/dot/",
              created_at_iso: "2026-12-09T17:00:00Z",
            },
          ],
          comments: [
            {
              id: "t1_2",
              body: "Check stop at Glenmore",
              permalink: "/r/Calgary/comments/1/dot/2/",
              created_at_iso: "2026-12-09T17:10:00Z",
            },
          ],
          cursor: null,
        }),
      ),
    );

    const posts = await fetchRedditSubredditSearch({
      subreddit: "Calgary",
      query: 'DOT OR "check stop"',
      timeframe: "day",
      postsPerPoll: 10,
    });
    expect(posts.map((p) => p.id)).toEqual(["t3_1", "t1_2"]);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/reddit/subreddit/search");
    expect(url.searchParams.get("subreddit")).toBe("Calgary");
    expect(url.searchParams.get("sort")).toBe("new");
    expect(url.searchParams.get("timeframe")).toBe("day");
  });

  it("fetches X search posts", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          posts: [
            {
              rest_id: "9001",
              url: "https://x.com/yyc/status/9001",
              legacy: { full_text: "DOT sting on Stoney NB", created_at: "Wed Dec 09 17:00:00 +0000 2026" },
            },
          ],
          cursor: null,
        }),
      ),
    );

    const posts = await fetchXSearchPosts({ query: '"Alberta DOT"', postsPerPoll: 10 });
    expect(posts).toHaveLength(1);
    expect(posts[0].id).toBe("9001");
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe("/v1/twitter/search/posts");
  });

  it("fetches Instagram hashtag posts stripping leading #", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          posts: [{ id: "ig1", shortcode: "ABC", caption: "DOT on Deerfoot #AlbertaDOT" }],
          cursor: null,
        }),
      ),
    );

    const posts = await fetchInstagramHashtagPosts({
      hashtag: "#AlbertaDOT",
      datePosted: "last-day",
      postsPerPoll: 10,
    });
    expect(posts[0].permalink).toBe("https://www.instagram.com/p/ABC/");
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/instagram/search/hashtag");
    expect(url.searchParams.get("hashtag")).toBe("AlbertaDOT");
    expect(url.searchParams.get("date_posted")).toBe("last-day");
  });

  it("fetches Threads search posts", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          posts: [
            {
              id: "th1",
              code: "C1",
              user: { username: "ab" },
              caption: { text: "DOT sting Hwy 2" },
              taken_at: 1796839200,
            },
          ],
        }),
      ),
    );

    const posts = await fetchThreadsSearchPosts({ query: "Alberta DOT", postsPerPoll: 10 });
    expect(posts[0].permalink).toBe("https://www.threads.com/@ab/post/C1");
    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe("/v1/threads/search");
  });

  it("fetches Bluesky posts via ScrapeCreators Google search", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            results: [
              {
                url: "https://bsky.app/profile/ab.bsky.social/post/3abc",
                title: "DOT check",
                description: "1 hour ago — DOT on Hwy 2 near Leduc",
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, results: [] })));

    const posts = await fetchBlueskySearchPosts(
      { query: 'site:bsky.app/profile "Alberta DOT"', datePosted: "last-day", postsPerPoll: 10 },
      NOW,
    );
    expect(posts).toHaveLength(1);
    expect(posts[0].id).toBe("ab.bsky.social/3abc");
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/google/search");
    expect(url.searchParams.get("region")).toBe("CA");
    expect(url.searchParams.get("date_posted")).toBe("last-day");
  });

  it("fetches TikTok keyword search videos", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          search_item_list: [
            {
              aweme_info: {
                aweme_id: "777",
                desc: "Alberta DOT check stop Hwy 16",
                create_time: 1796839200,
                author: { unique_id: "trucker780" },
              },
            },
          ],
          cursor: null,
        }),
      ),
    );

    const posts = await fetchTikTokSearchPosts({ query: "Alberta DOT", datePosted: "yesterday", postsPerPoll: 10 });
    expect(posts[0].id).toBe("777");
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/tiktok/search/keyword");
    expect(url.searchParams.get("date_posted")).toBe("yesterday");
    expect(url.searchParams.get("sort_by")).toBe("date-posted");
    expect(url.searchParams.get("region")).toBe("CA");
  });

  it("dispatches every configured source kind via fetchSourcePosts", async () => {
    const representativeKinds = new Set<string>();
    for (const source of SOURCES) {
      if (representativeKinds.has(source.kind)) continue;
      representativeKinds.add(source.kind);
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, posts: [], results: [], search_item_list: [] })),
      );
      await expect(fetchSourcePosts(source)).resolves.toEqual([]);
    }
    expect(representativeKinds.size).toBe(7);
  });
});

describe("safePostUrl / safeFacebookUrl", () => {
  it("keeps https Facebook links", () =>
    expect(safeFacebookUrl("https://www.facebook.com/groups/1/posts/2/")).toBe(
      "https://www.facebook.com/groups/1/posts/2/",
    ));

  it("validates hosts per platform", () => {
    expect(safePostUrl("https://www.reddit.com/r/Calgary/comments/1/x/", "reddit")).toBe(
      "https://www.reddit.com/r/Calgary/comments/1/x/",
    );
    expect(safePostUrl("https://x.com/user/status/123", "x")).toBe("https://x.com/user/status/123");
    expect(safePostUrl("https://twitter.com/user/status/123", "x")).toBe("https://twitter.com/user/status/123");
    expect(safePostUrl("https://www.instagram.com/reel/ABC/", "instagram")).toBe("https://www.instagram.com/reel/ABC/");
    expect(safePostUrl("https://www.threads.com/@user/post/ABC", "threads")).toBe(
      "https://www.threads.com/@user/post/ABC",
    );
    expect(safePostUrl("https://www.threads.net/@user/post/ABC", "threads")).toBe(
      "https://www.threads.net/@user/post/ABC",
    );
    expect(safePostUrl("https://bsky.app/profile/u/post/123", "bluesky")).toBe("https://bsky.app/profile/u/post/123");
    expect(safePostUrl("https://www.tiktok.com/@u/video/123", "tiktok")).toBe("https://www.tiktok.com/@u/video/123");

    // Cross-platform host mismatch rejected
    expect(safePostUrl("https://x.com/user/status/123", "reddit")).toBeNull();
    expect(safePostUrl("https://www.reddit.com/r/Calgary/", "facebook")).toBeNull();
  });

  it("rejects other hosts, schemes and junk", () => {
    expect(safeFacebookUrl("javascript:alert(1)")).toBeNull();
    expect(safeFacebookUrl("http://www.facebook.com/x")).toBeNull();
    expect(safeFacebookUrl("https://facebook.com.evil.example/x")).toBeNull();
    expect(safeFacebookUrl("not a url")).toBeNull();
    expect(safeFacebookUrl(null)).toBeNull();
  });
});
