import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordFeedCheck = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ingest/stale-feed", () => ({ recordFeedCheck }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), flush: vi.fn(async () => true) }));

import { imageExpiry, isImageLive, orderImages, type SightingImage, visibleImages } from "@/lib/images";
import { extractImages, imageKey, mergeImages, safeImageUrl } from "@/lib/ingest/extract-images";
import { toJudgements } from "@/lib/ingest/judge-images";
import { fetchFacebookCommentImages, toGroupPost, toRedditPost, toTwitterPost } from "@/lib/ingest/scrapecreators";

// 0x6957a1c0 = 1767350720 = 2026-01-02T10:45:20Z
const FB_PHOTO =
  "https://scontent-yyc1-1.xx.fbcdn.net/v/t39.30808-6/758830787_3514594738697463_8972400827800752017_n.jpg?stp=dst-jpg_tt6&_nc_cat=1&oh=00_abc&oe=6957A1C0";
const FB_PHOTO_SMALL =
  "https://scontent-yyc1-1.xx.fbcdn.net/v/t39.30808-6/758830787_3514594738697463_8972400827800752017_n.jpg?stp=dst-jpg_s320x320&oe=6957B000";
const FB_PROFILE =
  "https://scontent-yyc1-1.xx.fbcdn.net/v/t39.30808-1/314736958_5594862160549607_6813966805720100594_n.jpg?stp=cp0_dst-jpg_s64x64&oe=6957A1C0";
const FB_COMMENT_PHOTO =
  "https://scontent-yyc1-1.xx.fbcdn.net/v/t39.30808-6/900000001_111_222_n.jpg?_nc_cat=1&oe=6957A1C0";

describe("imageExpiry", () => {
  it("reads Facebook's hex `oe`", () => expect(imageExpiry(FB_PHOTO)?.toISOString()).toBe("2026-01-02T10:45:20.000Z"));

  it("reads TikTok's `x-expires`", () =>
    expect(
      imageExpiry(
        "https://p16-sign-va.tiktokcdn.com/obj/cover.jpeg?x-expires=1767350720&x-signature=abc",
      )?.toISOString(),
    ).toBe("2026-01-02T10:45:20.000Z"));

  it("reads a plain `expires`", () =>
    expect(imageExpiry("https://example.com/a.jpg?expires=1767350720")?.toISOString()).toBe(
      "2026-01-02T10:45:20.000Z",
    ));

  it("is null when the link doesn't say, or says nonsense", () => {
    expect(imageExpiry("https://pbs.twimg.com/media/abc.jpg")).toBeNull();
    expect(imageExpiry("https://x.fbcdn.net/a.jpg?oe=zzzz")).toBeNull();
    expect(imageExpiry("https://x.fbcdn.net/a.jpg?oe=1")).toBeNull(); // 1970
    expect(imageExpiry("not a url")).toBeNull();
  });
});

describe("isImageLive", () => {
  const at = Date.parse("2026-01-02T10:00:00Z");
  it("keeps links until they expire", () => {
    expect(isImageLive({ expiresAt: "2026-01-02T10:45:20.000Z" }, at)).toBe(true);
    expect(isImageLive({ expiresAt: "2026-01-02T09:59:59.000Z" }, at)).toBe(false);
  });
  it("keeps links with no expiry", () => expect(isImageLive({ expiresAt: null }, at)).toBe(true));
});

const img = (
  url: string,
  scene: boolean | null,
  fromComment = false,
  expiresAt: string | null = null,
): SightingImage => ({
  url,
  scene,
  fromComment,
  expiresAt,
});

describe("orderImages", () => {
  it("puts scene photos first, unjudged next, the rest last; post photos before comment photos", () => {
    const ordered = orderImages([
      img("meme", false),
      img("comment-scene", true, true),
      img("unjudged", null),
      img("post-scene", true),
      img("comment-unjudged", null, true),
    ]);
    expect(ordered.map((i) => i.url)).toEqual(["post-scene", "comment-scene", "unjudged", "comment-unjudged", "meme"]);
  });

  it("keeps the original order within a group", () =>
    expect(orderImages([img("a", true), img("b", true), img("c", true)]).map((i) => i.url)).toEqual(["a", "b", "c"]));
});

describe("visibleImages", () => {
  const at = Date.parse("2026-01-02T10:00:00Z");
  it("drops expired links and orders the rest", () => {
    const shown = visibleImages(
      [
        img("old-scene", true, false, "2026-01-02T09:00:00.000Z"),
        img("meme", false),
        img("scene", true, true, "2026-01-03T00:00:00.000Z"),
      ],
      at,
    );
    expect(shown.map((i) => i.url)).toEqual(["scene", "meme"]);
  });
  it("handles a sighting with no photos", () => expect(visibleImages(undefined, at)).toEqual([]));
});

describe("safeImageUrl", () => {
  it("accepts photos on the platform's CDN", () => {
    expect(safeImageUrl(FB_PHOTO, "facebook")).toBe(FB_PHOTO);
    expect(safeImageUrl("https://pbs.twimg.com/media/GabcXYZ?format=jpg&name=large", "x")).not.toBeNull();
  });

  it("rejects other hosts, http, videos and profile pictures", () => {
    expect(safeImageUrl(FB_PHOTO, "reddit")).toBeNull();
    expect(safeImageUrl("https://evil.example/a.jpg", "facebook")).toBeNull();
    expect(safeImageUrl(FB_PHOTO.replace("https:", "http:"), "facebook")).toBeNull();
    expect(safeImageUrl("https://video-yyc1-1.xx.fbcdn.net/v/t42/abc_n.mp4?oe=1", "facebook")).toBeNull();
    expect(safeImageUrl(FB_PROFILE, "facebook")).toBeNull();
    expect(safeImageUrl("https://pbs.twimg.com/profile_images/1/a.jpg", "x")).toBeNull();
    expect(safeImageUrl("javascript:alert(1)", "facebook")).toBeNull();
    expect(safeImageUrl(42, "facebook")).toBeNull();
  });

  it("undoes Reddit's escaped ampersands", () =>
    expect(safeImageUrl("https://preview.redd.it/abc.jpg?width=640&amp;s=xyz", "reddit")).toBe(
      "https://preview.redd.it/abc.jpg?width=640&s=xyz",
    ));
});

describe("imageKey", () => {
  it("is the same for every size and re-signed link of one photo", () =>
    expect(imageKey(FB_PHOTO)).toBe(imageKey(FB_PHOTO_SMALL)));
  it("drops TikTok's size suffix", () =>
    expect(imageKey("https://p16.tiktokcdn.com/tos/abc123~tplv-photomode:300:400.jpeg")).toBe("abc123"));
});

describe("extractImages", () => {
  it("finds post photos, skips profile pictures and repeats, and marks comment photos", () => {
    const images = extractImages(
      {
        image: FB_PHOTO,
        images: [FB_PHOTO_SMALL],
        author: { profile_picture: FB_PROFILE },
        topComments: [
          { text: "here", attachments: [{ photo: { uri: FB_COMMENT_PHOTO } }], author: { image: FB_PROFILE } },
        ],
      },
      "facebook",
    );
    expect(images).toEqual([
      { url: FB_PHOTO, fromComment: false },
      { url: FB_COMMENT_PHOTO, fromComment: true },
    ]);
  });

  it("merges lists without repeating a photo", () =>
    expect(
      mergeImages([{ url: FB_PHOTO, fromComment: false }], [{ url: FB_PHOTO_SMALL, fromComment: true }]),
    ).toHaveLength(1));
});

describe("post photos from each source", () => {
  it("Facebook group post: photos, top comment photos and comment count", () => {
    const post = toGroupPost({
      id: "1",
      text: "DOT Hwy 2 NB at Airdrie",
      publishTime: 1767350000,
      permalink: "https://www.facebook.com/groups/1/permalink/1/",
      image: FB_PHOTO,
      commentCount: 4,
      topComments: [{ id: "c1", attachments: [{ media: { image: { uri: FB_COMMENT_PHOTO } } }] }],
    } as Parameters<typeof toGroupPost>[0]);
    expect(post?.images).toEqual([
      { url: FB_PHOTO, fromComment: false },
      { url: FB_COMMENT_PHOTO, fromComment: true },
    ]);
    expect(post?.commentCount).toBe(4);
  });

  it("Facebook post with no photos has none", () =>
    expect(toGroupPost({ id: "2", text: "DOT at Balzac", publishTime: 1767350000 })?.images).toBeUndefined());

  it("Reddit: the preview photo, once", () => {
    const post = toRedditPost({
      id: "r1",
      title: "DOT on Deerfoot",
      url: "https://i.redd.it/abc.jpg",
      preview: {
        images: [
          {
            source: { url: "https://preview.redd.it/abc.jpg?width=1080&amp;s=1" },
            resolutions: [{ url: "https://preview.redd.it/abc.jpg?width=108&amp;s=2" }],
          },
        ],
      },
    } as Parameters<typeof toRedditPost>[0]);
    expect(post?.images).toEqual([{ url: "https://i.redd.it/abc.jpg", fromComment: false }]);
  });

  it("X: tweet media, not the profile picture", () => {
    const post = toTwitterPost({
      rest_id: "9",
      legacy: {
        full_text: "Scale open",
        extended_entities: { media: [{ media_url_https: "https://pbs.twimg.com/media/Gabc.jpg" }] },
      },
      core: {
        user_results: {
          result: {
            legacy: { screen_name: "a", profile_image_url_https: "https://pbs.twimg.com/profile_images/1/a.jpg" },
          },
        },
      },
    } as Parameters<typeof toTwitterPost>[0]);
    expect(post?.images).toEqual([{ url: "https://pbs.twimg.com/media/Gabc.jpg", fromComment: false }]);
  });
});

describe("toJudgements", () => {
  it("lines answers up with the photos and ignores bad indexes", () =>
    expect(
      toJudgements(
        {
          photos: [
            { index: 1, scene: true },
            { index: 0, scene: false },
            { index: 7, scene: true },
          ],
        },
        3,
      ),
    ).toEqual([false, true, null]));
  it("leaves everything unjudged with no answer", () => expect(toJudgements(null, 2)).toEqual([null, null]));
});

describe("fetchFacebookCommentImages", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("SCRAPECREATORS_API_KEY", "test-key");
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("reads one page of comments and returns the photos attached to them", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          comments: [
            { id: "1", text: "yep", attachments: [], author: { profile_picture: FB_PROFILE } },
            { id: "2", text: "pic", attachments: [{ photo_image: { uri: FB_COMMENT_PHOTO } }] },
          ],
        }),
      ),
    );
    const result = await fetchFacebookCommentImages("https://www.facebook.com/groups/1/permalink/2/");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/facebook/post/comments");
    expect(url.searchParams.get("url")).toBe("https://www.facebook.com/groups/1/permalink/2/");
    expect(result).toEqual({ images: [{ url: FB_COMMENT_PHOTO, fromComment: true }], comments: 2 });
  });
});
