import "server-only";
import * as Sentry from "@sentry/nextjs";
import { isAccountErrorStatus, ScrapeCreatorsAccountError } from "@/lib/ingest/account-error";
import { type ExtractedImage, extractImages, mergeImages } from "@/lib/ingest/extract-images";
import type {
  BlueskySearchSource,
  InstagramHashtagSource,
  RedditSubredditSearchSource,
  Source,
  SourcePlatform,
  ThreadsSearchSource,
  TikTokSearchSource,
  XSearchSource,
} from "@/lib/ingest/sources";
import { recordFeedCheck } from "@/lib/ingest/stale-feed";

export type SocialPost = {
  id: string;
  text: string | null;
  /** When it was posted, as an ISO string; null when the API didn't say. */
  postedAt: string | null;
  permalink: string | null;
  /** Photo links in the post (and any comments that came with it); left out when there are none. */
  images?: ExtractedImage[];
  /** How many comments the post had when read (Facebook only), to know when to look for comment photos. */
  commentCount?: number;
};

/** Backwards-compatible alias for Facebook group posts. */
export type GroupPost = SocialPost;

type FacebookApiPost = {
  id?: string | number | null;
  text?: string | null;
  publishTime?: number | null;
  permalink?: string | null;
  url?: string | null;
  commentCount?: number | null;
  topComments?: unknown[] | null;
};

type FacebookApiResponse = { success?: boolean; posts?: FacebookApiPost[] | null; cursor?: string | null };

type RedditApiPost = {
  id?: string | null;
  post_id?: string | null;
  title?: string | null;
  selftext?: string | null;
  body?: string | null;
  url?: string | null;
  permalink?: string | null;
  created_at_iso?: string | null;
  created_at?: string | number | null;
  created_utc?: number | null;
};

type RedditApiComment = {
  id?: string | null;
  body?: string | null;
  url?: string | null;
  permalink?: string | null;
  created_at_iso?: string | null;
  created_at?: string | number | null;
  created_utc?: number | null;
  post?: { title?: string | null } | null;
};

type RedditSearchResponse = {
  success?: boolean;
  posts?: RedditApiPost[] | null;
  comments?: RedditApiComment[] | null;
  cursor?: string | null;
};

type TwitterApiPost = {
  rest_id?: string | null;
  id?: string | number | null;
  url?: string | null;
  full_text?: string | null;
  text?: string | null;
  created_at?: string | number | null;
  legacy?: {
    id_str?: string | null;
    full_text?: string | null;
    created_at?: string | null;
  } | null;
  core?: {
    user_results?: {
      result?: {
        legacy?: { screen_name?: string | null } | null;
      } | null;
    } | null;
  } | null;
};

type TwitterSearchResponse = {
  success?: boolean;
  posts?: TwitterApiPost[] | null;
  tweets?: TwitterApiPost[] | null;
  cursor?: string | null;
};

type InstagramApiPost = {
  id?: string | number | null;
  pk?: string | number | null;
  shortcode?: string | null;
  code?: string | null;
  url?: string | null;
  caption?: string | { text?: string | null } | null;
  taken_at?: number | string | null;
  taken_at_timestamp?: number | string | null;
  timestamp?: number | string | null;
  created_at?: number | string | null;
};

type InstagramHashtagResponse = {
  success?: boolean;
  posts?: InstagramApiPost[] | null;
  cursor?: string | null;
};

type ThreadsApiPost = {
  id?: string | number | null;
  pk?: string | number | null;
  code?: string | null;
  url?: string | null;
  taken_at?: number | string | null;
  created_at?: number | string | null;
  user?: { username?: string | null } | null;
  caption?: string | { text?: string | null } | null;
  text_post_app_info?: {
    text_fragments?: {
      fragments?: Array<{ plaintext?: string | null }> | null;
    } | null;
  } | null;
};

type ThreadsSearchResponse = {
  success?: boolean;
  posts?: ThreadsApiPost[] | null;
};

type GoogleSearchResult = {
  url?: string | null;
  title?: string | null;
  description?: string | null;
};

type GoogleSearchResponse = {
  success?: boolean;
  results?: GoogleSearchResult[] | null;
};

type TikTokAweme = {
  aweme_id?: string | number | null;
  id?: string | number | null;
  desc?: string | null;
  create_time?: number | string | null;
  share_url?: string | null;
  url?: string | null;
  author?: { unique_id?: string | null } | null;
  video?: { cover?: unknown } | null;
  image_post_info?: { images?: unknown[] | null } | null;
};

type TikTokSearchResponse = {
  success?: boolean;
  search_item_list?: Array<{ aweme_info?: TikTokAweme | null } & TikTokAweme> | null;
  aweme_list?: TikTokAweme[] | null;
  cursor?: string | number | null;
};

const API_BASE = "https://api.scrapecreators.com";
const ENDPOINTS = {
  facebookGroupPosts: `${API_BASE}/v1/facebook/group/posts`,
  redditSubredditSearch: `${API_BASE}/v1/reddit/subreddit/search`,
  twitterSearchPosts: `${API_BASE}/v1/twitter/search/posts`,
  instagramHashtag: `${API_BASE}/v1/instagram/search/hashtag`,
  threadsSearch: `${API_BASE}/v1/threads/search`,
  googleSearch: `${API_BASE}/v1/google/search`,
  tiktokSearchKeyword: `${API_BASE}/v1/tiktok/search/keyword`,
  facebookPostComments: `${API_BASE}/v1/facebook/post/comments`,
} as const;

/** Stops a bad cursor from paging forever; each page costs a credit. */
const MAX_GROUP_PAGES = 10;
/** Search endpoints return ~10-25 results per page; cap paging to control credits. */
const MAX_SEARCH_PAGES = 2;

function requireApiKey(): string {
  const apiKey = process.env.SCRAPECREATORS_API_KEY;
  if (!apiKey) throw new Error("SCRAPECREATORS_API_KEY is not set");
  return apiKey;
}

async function requestJson<T>(endpoint: string, params: URLSearchParams, apiKey: string): Promise<T> {
  const res = await fetch(`${endpoint}?${params}`, { headers: { "x-api-key": apiKey } });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 500);
    if (isAccountErrorStatus(res.status)) {
      const err = new ScrapeCreatorsAccountError(res.status);
      await reportAccountError(err, endpoint, body);
      throw err;
    }
    throw new Error(`ScrapeCreators ${res.status}: ${body}`);
  }
  return (await res.json()) as T;
}

/**
 * Tells Sentry that ScrapeCreators refused the account (out of credits, bad
 * key, access denied). Grouped per status and UTC day, so a day of failed
 * polls is one Sentry issue (and the Sentry poll opens one GitHub issue), and
 * an outage on a later day opens a new one. Never throws.
 */
async function reportAccountError(err: ScrapeCreatorsAccountError, endpoint: string, body: string): Promise<void> {
  try {
    Sentry.captureException(err, {
      level: "error",
      fingerprint: ["scrapecreators-account", String(err.status), new Date().toISOString().slice(0, 10)],
      tags: { scrapecreators_status: String(err.status) },
      extra: { endpoint: new URL(endpoint).pathname, response: body },
    });
    // A serverless function can stop as soon as the step ends: send it first.
    await Sentry.flush(2000);
  } catch (reportErr) {
    console.warn("[poll] reporting the ScrapeCreators account error to Sentry failed", reportErr);
  }
}

/**
 * Fetches recent candidate posts for any configured ingestion source through
 * ScrapeCreators. `newestKnown` is the time of the newest post already saved
 * from the source, used to spot an old copy of a Facebook group.
 */
export async function fetchSourcePosts(source: Source, newestKnown: string | null = null): Promise<SocialPost[]> {
  switch (source.kind) {
    case "facebook-group":
      return fetchGroupPosts(source.groupUrl, { maxPosts: source.postsPerPoll, newestKnown, sourceId: source.id });
    case "reddit-subreddit-search":
      return fetchRedditSubredditSearch(source);
    case "x-search":
      return fetchXSearchPosts(source);
    case "instagram-hashtag":
      return fetchInstagramHashtagPosts(source);
    case "threads-search":
      return fetchThreadsSearchPosts(source);
    case "bluesky-search":
      return fetchBlueskySearchPosts(source);
    case "tiktok-search":
      return fetchTikTokSearchPosts(source);
  }
}

/** How many more times to ask for a group's first page when it comes back old; each costs a credit. */
export const STALE_RETRIES = 3;
/**
 * Waits before each retry. Facebook's logged-out view hands out different
 * copies of a group on separate reads, and reads close together tend to get
 * the same one, so the gaps grow.
 */
export const STALE_RETRY_DELAYS_MS = [3000, 8000, 15000] as const;

/**
 * Reads a public Facebook group's newest posts through ScrapeCreators. Each
 * page is about 3 posts and costs 1 credit, so it pages only until it has
 * `maxPosts` posts.
 *
 * Facebook's logged-out view of a group sometimes serves a copy that is days
 * old (ScrapeCreators can't prevent it). Given `newestKnown` (the time of the
 * newest post already saved), a first page with nothing that new is asked for
 * again, up to STALE_RETRIES times, and the newest of the reads is used. If
 * every read is old the newest one is still used, as the newest saved post
 * may have been deleted. Whether the source came back current is recorded, so
 * Sentry hears about it only once it has stayed old for hours.
 */
export async function fetchGroupPosts(
  groupUrl: string,
  {
    maxPosts = 10,
    newestKnown = null,
    sourceId = groupUrl,
  }: {
    maxPosts?: number;
    newestKnown?: string | null;
    /** Names the source in logs and reports. */
    sourceId?: string;
  } = {},
): Promise<GroupPost[]> {
  const apiKey = requireApiKey();
  const readPage = async (cursor: string | null) => {
    const params = new URLSearchParams({ url: groupUrl, sort_by: "CHRONOLOGICAL" });
    if (cursor) params.set("cursor", cursor);
    const body = await requestJson<FacebookApiResponse>(ENDPOINTS.facebookGroupPosts, params, apiKey);
    const raw = body.posts ?? [];
    const posts = raw.map(toGroupPost).filter((p) => p !== null);
    if (posts.length < raw.length) {
      console.warn(`[poll] ${sourceId}: dropped ${raw.length - posts.length} posts without an id`);
    }
    return { posts, cursor: body.cursor ?? null };
  };

  let page = await readPage(null);
  for (let retry = 1; retry <= STALE_RETRIES && isOldCopy(page.posts, newestKnown); retry++) {
    console.warn(
      `[poll] ${sourceId}: old copy (newest ${newestPostedAt(page.posts) ?? "none"}, already have ${newestKnown}), retry ${retry}`,
    );
    await new Promise((resolve) => setTimeout(resolve, STALE_RETRY_DELAYS_MS[retry - 1] ?? 0));
    try {
      const again = await readPage(null);
      if (isNewerPage(again.posts, page.posts)) page = again;
    } catch (err) {
      // The copy in hand is still usable; an error here must not lose it.
      console.warn(`[poll] ${sourceId}: retry ${retry} failed`, err);
    }
  }
  if (newestKnown) {
    const newest = newestPostedAt(page.posts);
    // A page of undated posts can't be judged either way.
    if (page.posts.length === 0 || newest !== null) {
      await recordFeedCheck(sourceId, { old: isOldCopy(page.posts, newestKnown), newest, newestKnown });
    }
  }

  const posts = new Map<string, GroupPost>();
  let cursor: string | null = null;
  for (let read = 1; ; read++) {
    for (const post of page.posts) if (!posts.has(post.id)) posts.set(post.id, post);
    if (posts.size >= maxPosts || read >= MAX_GROUP_PAGES || !page.cursor || page.cursor === cursor) break;
    cursor = page.cursor;
    page = await readPage(cursor);
  }
  const all = [...posts.values()];
  console.info(`[poll] ${sourceId}: read ${all.length} posts, newest ${newestPostedAt(all) ?? "unknown"}`);
  return all.slice(0, maxPosts);
}

/** The latest post time in `posts`, or null when none has one. */
function newestPostedAt(posts: GroupPost[]): string | null {
  return posts.reduce<string | null>((max, p) => (p.postedAt && (!max || p.postedAt > max) ? p.postedAt : max), null);
}

/** Whether page `a` has newer posts than page `b`; a page with posts beats an empty one. */
function isNewerPage(a: GroupPost[], b: GroupPost[]): boolean {
  if (b.length === 0) return a.length > 0;
  const newestA = newestPostedAt(a);
  const newestB = newestPostedAt(b);
  return newestA !== null && (newestB === null || newestA > newestB);
}

/** Whether a first page has nothing as new as `newestKnown`. Posts with no readable times can't be judged. */
function isOldCopy(posts: GroupPost[], newestKnown: string | null): boolean {
  if (!newestKnown) return false;
  if (posts.length === 0) return true;
  const newest = newestPostedAt(posts);
  return newest !== null && newest < newestKnown;
}

export async function fetchRedditSubredditSearch(
  source: Pick<RedditSubredditSearchSource, "subreddit" | "query" | "timeframe" | "postsPerPoll">,
): Promise<SocialPost[]> {
  const apiKey = requireApiKey();
  const maxPosts = source.postsPerPoll;
  const posts: SocialPost[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < MAX_SEARCH_PAGES && posts.length < maxPosts; page++) {
    const params = new URLSearchParams({
      subreddit: source.subreddit,
      query: source.query,
      sort: "new",
      timeframe: source.timeframe ?? "day",
    });
    if (cursor) params.set("cursor", cursor);

    const body = await requestJson<RedditSearchResponse>(ENDPOINTS.redditSubredditSearch, params, apiKey);
    const items = [...(body.posts ?? []).map(toRedditPost), ...(body.comments ?? []).map(toRedditComment)];
    for (const item of items) {
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        posts.push(item);
      }
    }
    if (!body.cursor || body.cursor === cursor) break;
    cursor = body.cursor;
  }
  return posts.slice(0, maxPosts);
}

export async function fetchXSearchPosts(source: Pick<XSearchSource, "query" | "postsPerPoll">): Promise<SocialPost[]> {
  const apiKey = requireApiKey();
  const maxPosts = source.postsPerPoll;
  const posts: SocialPost[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < MAX_SEARCH_PAGES && posts.length < maxPosts; page++) {
    const params = new URLSearchParams({ query: source.query });
    if (cursor) params.set("cursor", cursor);

    const body = await requestJson<TwitterSearchResponse>(ENDPOINTS.twitterSearchPosts, params, apiKey);
    for (const post of (body.posts ?? body.tweets ?? []).map(toTwitterPost)) {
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

export async function fetchInstagramHashtagPosts(
  source: Pick<InstagramHashtagSource, "hashtag" | "datePosted" | "postsPerPoll">,
): Promise<SocialPost[]> {
  const apiKey = requireApiKey();
  const maxPosts = source.postsPerPoll;
  const hashtag = source.hashtag.replace(/^#+/, "");
  const posts: SocialPost[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < MAX_SEARCH_PAGES && posts.length < maxPosts; page++) {
    const params = new URLSearchParams({
      hashtag,
      date_posted: source.datePosted ?? "last-day",
      media_type: "all",
    });
    if (cursor) params.set("cursor", cursor);

    const body = await requestJson<InstagramHashtagResponse>(ENDPOINTS.instagramHashtag, params, apiKey);
    for (const post of (body.posts ?? []).map(toInstagramPost)) {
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

export async function fetchThreadsSearchPosts(
  source: Pick<ThreadsSearchSource, "query" | "postsPerPoll">,
): Promise<SocialPost[]> {
  const apiKey = requireApiKey();
  const params = new URLSearchParams({ query: source.query, trim: "true" });
  const body = await requestJson<ThreadsSearchResponse>(ENDPOINTS.threadsSearch, params, apiKey);
  const posts: SocialPost[] = [];
  const seen = new Set<string>();
  for (const post of (body.posts ?? []).map(toThreadsPost)) {
    if (post && !seen.has(post.id)) {
      seen.add(post.id);
      posts.push(post);
    }
  }
  return posts.slice(0, source.postsPerPoll);
}

export async function fetchBlueskySearchPosts(
  source: Pick<BlueskySearchSource, "query" | "datePosted" | "postsPerPoll">,
  now: number = Date.now(),
): Promise<SocialPost[]> {
  const apiKey = requireApiKey();
  const maxPosts = source.postsPerPoll;
  const posts: SocialPost[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= MAX_SEARCH_PAGES && posts.length < maxPosts; page++) {
    const params = new URLSearchParams({
      query: source.query,
      region: "CA",
      date_posted: source.datePosted ?? "last-day",
      page: String(page),
    });
    const body = await requestJson<GoogleSearchResponse>(ENDPOINTS.googleSearch, params, apiKey);
    const results = body.results ?? [];
    for (const post of results.map((r) => toBlueskyPost(r, now))) {
      if (post && !seen.has(post.id)) {
        seen.add(post.id);
        posts.push(post);
      }
    }
    if (results.length === 0) break;
  }
  return posts.slice(0, maxPosts);
}

export async function fetchTikTokSearchPosts(
  source: Pick<TikTokSearchSource, "query" | "datePosted" | "postsPerPoll">,
): Promise<SocialPost[]> {
  const apiKey = requireApiKey();
  const maxPosts = source.postsPerPoll;
  const posts: SocialPost[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < MAX_SEARCH_PAGES && posts.length < maxPosts; page++) {
    const params = new URLSearchParams({
      query: source.query,
      date_posted: source.datePosted ?? "yesterday",
      sort_by: "date-posted",
      region: "CA",
      trim: "true",
    });
    if (cursor) params.set("cursor", cursor);

    const body = await requestJson<TikTokSearchResponse>(ENDPOINTS.tiktokSearchKeyword, params, apiKey);
    const rawItems: TikTokAweme[] = [
      ...(body.search_item_list ?? []).map((item) => item.aweme_info ?? item),
      ...(body.aweme_list ?? []),
    ];
    for (const post of rawItems.map(toTikTokPost)) {
      if (post && !seen.has(post.id)) {
        seen.add(post.id);
        posts.push(post);
      }
    }
    const nextCursor = body.cursor != null && body.cursor !== "" ? String(body.cursor) : null;
    if (!nextCursor || nextCursor === cursor) break;
    cursor = nextCursor;
  }
  return posts.slice(0, maxPosts);
}

type FacebookCommentsResponse = {
  success?: boolean;
  comments?: Array<{ attachments?: unknown[] | null } & Record<string, unknown>> | null;
};

/**
 * Reads the first page of comments on a Facebook post (1 credit) and returns
 * the photos people attached to them. ScrapeCreators says comments carry
 * "media attachments when available" without documenting their shape, so
 * the attachments are walked for photo links, and an attachment with none
 * is logged with its keys so the shape can be checked.
 */
export async function fetchFacebookCommentImages(
  postUrl: string,
): Promise<{ images: ExtractedImage[]; comments: number }> {
  const apiKey = requireApiKey();
  const body = await requestJson<FacebookCommentsResponse>(
    ENDPOINTS.facebookPostComments,
    new URLSearchParams({ url: postUrl }),
    apiKey,
  );
  const comments = body.comments ?? [];
  const images: ExtractedImage[][] = [];
  for (const comment of comments) {
    const attachments = comment.attachments ?? [];
    if (!attachments.length) continue;
    const found = extractImages(attachments, "facebook", true);
    if (!found.length) {
      const first = attachments[0];
      const keys = first && typeof first === "object" ? Object.keys(first).join(",") : typeof first;
      console.info(`[photos] comment attachment with no photo link (keys: ${keys})`);
    }
    images.push(found);
  }
  return { images: mergeImages(...images), comments: comments.length };
}

export function toGroupPost(p: FacebookApiPost): GroupPost | null {
  if (p.id == null || p.id === "") return null;
  const { topComments, ...rest } = p;
  const images = mergeImages(extractImages(rest, "facebook"), extractImages(topComments, "facebook", true));
  const commentCount = typeof p.commentCount === "number" && p.commentCount >= 0 ? p.commentCount : undefined;
  return {
    id: String(p.id),
    text: p.text?.trim() || null,
    postedAt: parseTimestamp(p.publishTime),
    permalink: p.permalink ?? p.url ?? null,
    images: images.length ? images : undefined,
    commentCount,
  };
}

export function toRedditPost(p: RedditApiPost): SocialPost | null {
  const id = p.id || p.post_id;
  if (!id) return null;
  const text = [p.title?.trim(), (p.selftext ?? p.body)?.trim()].filter(Boolean).join("\n\n") || null;
  return {
    id: String(id),
    text,
    postedAt: parseTimestamp(p.created_at_iso ?? p.created_at ?? p.created_utc),
    permalink: normalizeRedditPermalink(p.permalink) ?? p.url ?? null,
    images: imagesOrUndefined(p, "reddit"),
  };
}

export function toRedditComment(c: RedditApiComment): SocialPost | null {
  if (!c.id) return null;
  const text = [c.post?.title?.trim(), c.body?.trim()].filter(Boolean).join("\n\n") || null;
  return {
    id: String(c.id),
    text,
    postedAt: parseTimestamp(c.created_at_iso ?? c.created_at ?? c.created_utc),
    permalink: normalizeRedditPermalink(c.permalink) ?? c.url ?? null,
    images: imagesOrUndefined(c, "reddit"),
  };
}

export function toTwitterPost(p: TwitterApiPost): SocialPost | null {
  const id = p.rest_id ?? p.legacy?.id_str ?? (p.id != null && p.id !== "" ? String(p.id) : null);
  if (!id) return null;
  const text = (p.legacy?.full_text ?? p.full_text ?? p.text)?.trim() || null;
  const screenName = p.core?.user_results?.result?.legacy?.screen_name;
  const permalink = p.url ?? (screenName ? `https://x.com/${screenName}/status/${id}` : null);
  return {
    id: String(id),
    text,
    postedAt: parseTimestamp(p.legacy?.created_at ?? p.created_at),
    permalink,
    images: imagesOrUndefined(p, "x"),
  };
}

export function toInstagramPost(p: InstagramApiPost): SocialPost | null {
  const id = p.id ?? p.pk ?? p.shortcode ?? p.code;
  if (id == null || id === "") return null;
  const rawCaption = typeof p.caption === "string" ? p.caption : p.caption?.text;
  const shortcode = p.shortcode ?? p.code;
  return {
    id: String(id),
    text: rawCaption?.trim() || null,
    postedAt: parseTimestamp(p.taken_at ?? p.taken_at_timestamp ?? p.timestamp ?? p.created_at),
    permalink: p.url ?? (shortcode ? `https://www.instagram.com/p/${shortcode}/` : null),
    images: imagesOrUndefined(p, "instagram"),
  };
}

export function toThreadsPost(p: ThreadsApiPost): SocialPost | null {
  const id = p.id ?? p.pk ?? p.code;
  if (id == null || id === "") return null;
  const captionText = typeof p.caption === "string" ? p.caption : p.caption?.text;
  const fragmentText = p.text_post_app_info?.text_fragments?.fragments
    ?.map((f) => f.plaintext?.trim())
    .filter(Boolean)
    .join(" ");
  const text = (captionText || fragmentText)?.trim() || null;
  const username = p.user?.username?.replace(/^@/, "");
  const permalink = p.url ?? (username && p.code ? `https://www.threads.com/@${username}/post/${p.code}` : null);
  return {
    id: String(id),
    text,
    postedAt: parseTimestamp(p.taken_at ?? p.created_at),
    permalink,
    images: imagesOrUndefined(p, "threads"),
  };
}

export function toBlueskyPost(result: GoogleSearchResult, now: number = Date.now()): SocialPost | null {
  if (!result.url) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(result.url);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  if (parsedUrl.protocol !== "https:" || (host !== "bsky.app" && !host.endsWith(".bsky.app"))) return null;
  const match = parsedUrl.pathname.match(/^\/profile\/([^/]+)\/post\/([^/]+)\/?$/i);
  if (!match) return null;

  const id = `${match[1]}/${match[2]}`;
  const text = [result.title?.trim(), result.description?.trim()].filter(Boolean).join("\n") || null;
  return {
    id,
    text,
    postedAt: extractGoogleSnippetDate(result.description, now),
    permalink: `${parsedUrl.origin}${parsedUrl.pathname}`,
  };
}

export function toTikTokPost(info: TikTokAweme): SocialPost | null {
  const id = info.aweme_id ?? info.id;
  if (id == null || id === "") return null;
  const handle = info.author?.unique_id?.replace(/^@/, "");
  const permalink = handle
    ? `https://www.tiktok.com/@${handle}/video/${id}`
    : cleanUrlQuery(info.share_url ?? info.url);
  return {
    id: String(id),
    text: info.desc?.trim() || null,
    postedAt: parseTimestamp(info.create_time),
    permalink,
    // One still per video (the cover), plus the pictures of a photo post.
    images: imagesOrUndefined({ cover: info.video?.cover, photos: info.image_post_info?.images }, "tiktok"),
  };
}

const ALLOWED_HOSTS: Record<SourcePlatform, string[]> = {
  facebook: ["facebook.com", "fb.com"],
  reddit: ["reddit.com", "redd.it"],
  x: ["x.com", "twitter.com"],
  instagram: ["instagram.com"],
  threads: ["threads.com", "threads.net"],
  bluesky: ["bsky.app"],
  tiktok: ["tiktok.com"],
};

/**
 * Validates a post link returned by a third-party API before storing it or
 * rendering it in an `<a href>`: requires https and a host matching the
 * source's platform.
 */
export function safePostUrl(raw: string | null | undefined, platform: SourcePlatform): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    const allowed = ALLOWED_HOSTS[platform];
    const matches = allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
    return matches ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Backwards-compatible Facebook-only URL validator. */
export function safeFacebookUrl(raw: string | null | undefined): string | null {
  return safePostUrl(raw, "facebook");
}

function imagesOrUndefined(raw: unknown, platform: SourcePlatform): ExtractedImage[] | undefined {
  const images = extractImages(raw, platform);
  return images.length ? images : undefined;
}

function normalizeRedditPermalink(permalink: string | null | undefined): string | null {
  if (!permalink) return null;
  if (permalink.startsWith("/")) return `https://www.reddit.com${permalink}`;
  return permalink;
}

function cleanUrlQuery(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

/** Accepts Unix seconds, Unix milliseconds, ISO strings, or RFC 2822 dates. */
export function parseTimestamp(value: number | string | null | undefined): string | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return new Date(value < 1e12 ? value * 1000 : value).toISOString();
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) return parseTimestamp(Number(trimmed));
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
  }
  return null;
}

/**
 * Extracts a best-effort timestamp from a Google Search snippet when it
 * includes a relative age ("3 hours ago", "45 mins ago") or date prefix
 * ("Dec 9, 2026"). Returns null if no recognizable date appears.
 */
export function extractGoogleSnippetDate(snippet: string | null | undefined, now: number = Date.now()): string | null {
  if (!snippet) return null;
  const rel = snippet.match(/\b(\d+)\s+(minute|min|hour|hr|day)s?\s+ago\b/i);
  if (rel) {
    const amount = Number(rel[1]);
    const unit = rel[2].toLowerCase();
    const unitMs = unit.startsWith("min") ? 60_000 : unit.startsWith("h") ? 3_600_000 : 86_400_000;
    return new Date(now - amount * unitMs).toISOString();
  }
  const abs = snippet.match(/^\s*([A-Z][a-z]{2,8}\s+\d{1,2},\s+\d{4})\b/);
  if (abs) return parseTimestamp(abs[1]);
  return null;
}
