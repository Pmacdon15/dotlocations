import "server-only";

export type GroupPost = {
  id: string;
  text: string | null;
  /** When it was posted, as an ISO string; null when the API didn't say. */
  postedAt: string | null;
  permalink: string | null;
};

type ApiPost = {
  id?: string | number | null;
  text?: string | null;
  publishTime?: number | null;
  permalink?: string | null;
  url?: string | null;
};

type ApiResponse = { success?: boolean; posts?: ApiPost[] | null; cursor?: string | null };

const ENDPOINT = "https://api.scrapecreators.com/v1/facebook/group/posts";

/** Stops a bad cursor from paging forever; each page costs a credit. */
const MAX_PAGES = 10;

/**
 * Reads a public Facebook group's newest posts through ScrapeCreators. Each
 * page is about 3 posts and costs 1 credit, so it pages only until it has
 * `maxPosts` posts.
 */
export async function fetchGroupPosts(
  groupUrl: string,
  { maxPosts = 10 }: { maxPosts?: number } = {},
): Promise<GroupPost[]> {
  const apiKey = process.env.SCRAPECREATORS_API_KEY;
  if (!apiKey) throw new Error("SCRAPECREATORS_API_KEY is not set");

  const posts: GroupPost[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES && posts.length < maxPosts; page++) {
    const params = new URLSearchParams({ url: groupUrl, sort_by: "CHRONOLOGICAL" });
    if (cursor) params.set("cursor", cursor);

    const res = await fetch(`${ENDPOINT}?${params}`, { headers: { "x-api-key": apiKey } });
    if (!res.ok) throw new Error(`ScrapeCreators ${res.status}: ${(await res.text()).slice(0, 500)}`);
    const body = (await res.json()) as ApiResponse;

    for (const post of (body.posts ?? []).map(toGroupPost)) {
      if (post && !seen.has(post.id)) {
        seen.add(post.id);
        posts.push(post);
      }
    }
    if (!body.cursor || body.cursor === cursor) break;
    cursor = body.cursor;
  }
  return posts.slice(0, maxPosts);
}

export function toGroupPost(p: ApiPost): GroupPost | null {
  if (p.id == null || p.id === "") return null;
  return {
    id: String(p.id),
    text: p.text?.trim() || null,
    postedAt: toIso(p.publishTime),
    permalink: p.permalink ?? p.url ?? null,
  };
}

/**
 * The post's link, only if it is an https link to Facebook: it comes from a
 * third-party API and ends up in an href on the page.
 */
export function safeFacebookUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const isFacebook = host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com";
    return url.protocol === "https:" && isFacebook ? url.toString() : null;
  } catch {
    return null;
  }
}

/** publishTime is Unix seconds; accept milliseconds too in case that changes. */
function toIso(t: number | null | undefined): string | null {
  if (typeof t !== "number" || !Number.isFinite(t) || t <= 0) return null;
  return new Date(t < 1e12 ? t * 1000 : t).toISOString();
}
