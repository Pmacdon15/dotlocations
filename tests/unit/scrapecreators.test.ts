import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGroupPosts, safeFacebookUrl, toGroupPost } from "@/lib/ingest/scrapecreators";

const GROUP = "https://www.facebook.com/groups/976539117196331/";

describe("toGroupPost", () => {
  it("maps id, text, time and link", () =>
    expect(toGroupPost({ id: 123, text: " Check stop on Hwy 2 ", publishTime: 1796840000, url: "https://fb/x" })).toEqual({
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

describe("fetchGroupPosts", () => {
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

  it("pages with the cursor until it has maxPosts", async () => {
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
    fetchMock.mockResolvedValueOnce(new Response("out of credits", { status: 402 }));
    await expect(fetchGroupPosts(GROUP)).rejects.toThrow("ScrapeCreators 402: out of credits");
  });

  it("throws without an API key", async () => {
    vi.stubEnv("SCRAPECREATORS_API_KEY", "");
    await expect(fetchGroupPosts(GROUP)).rejects.toThrow("SCRAPECREATORS_API_KEY is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("safeFacebookUrl", () => {
  it("keeps https Facebook links", () =>
    expect(safeFacebookUrl("https://www.facebook.com/groups/1/posts/2/")).toBe("https://www.facebook.com/groups/1/posts/2/"));

  it("rejects other hosts, schemes and junk", () => {
    expect(safeFacebookUrl("javascript:alert(1)")).toBeNull();
    expect(safeFacebookUrl("http://www.facebook.com/x")).toBeNull();
    expect(safeFacebookUrl("https://facebook.com.evil.example/x")).toBeNull();
    expect(safeFacebookUrl("not a url")).toBeNull();
    expect(safeFacebookUrl(null)).toBeNull();
  });
});
