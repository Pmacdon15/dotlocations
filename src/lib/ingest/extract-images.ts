import type { SourcePlatform } from "@/lib/ingest/sources";

/** A photo link found in a ScrapeCreators response. */
export type ExtractedImage = {
  url: string;
  /** From a comment on the post rather than the post itself. */
  fromComment: boolean;
};

/** Photos kept per post (post and comments together); more is noise and AI cost. */
export const MAX_IMAGES_PER_POST = 12;

/**
 * Image CDN hosts per platform. Only links on these hosts are kept, so a
 * response can't make the site load images from anywhere else.
 */
const IMAGE_HOSTS: Record<SourcePlatform, string[]> = {
  facebook: ["fbcdn.net"],
  instagram: ["cdninstagram.com", "fbcdn.net"],
  threads: ["cdninstagram.com", "fbcdn.net"],
  reddit: ["i.redd.it", "preview.redd.it", "external-preview.redd.it", "i.imgur.com"],
  x: ["pbs.twimg.com"],
  tiktok: ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com"],
  bluesky: ["cdn.bsky.app"],
};

/** Keys whose subtree is about a person, not the post: profile pictures and avatars. */
const SKIP_KEY = /^(author|user|users|owner|core|profile|from|actor|avatar|creator|reactors?|music)$|profile|avatar/i;
/** Keys whose subtree is the post's comments. */
const COMMENT_KEY = /^(top_?comments|comments|preview_comments|topComments)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|avif)(?:$|[~?])/i;
const VIDEO_EXT = /\.(mp4|m3u8|mov|webm|mpd)(?:$|[?])/i;

/**
 * Checks a photo link from a third-party API before it is stored or put in an
 * `<img src>`: https, on the platform's image CDN, an image and not a video or
 * a profile picture. Reddit's HTML-escaped `&amp;` is undone. Returns the
 * cleaned link or null.
 */
export function safeImageUrl(raw: unknown, platform: SourcePlatform): string | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw.replaceAll("&amp;", "&"));
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!IMAGE_HOSTS[platform].some((domain) => host === domain || host.endsWith(`.${domain}`))) return null;
  if (host.startsWith("video") || host.startsWith("static.") || url.pathname.includes("rsrc.php")) return null;
  const path = url.pathname;
  if (VIDEO_EXT.test(path)) return null;
  // Facebook profile pictures live under t39.30808-1; posted photos under -6 and others.
  if (path.includes("/t39.30808-1/") || path.includes("/t1.30497-1/") || path.includes("profile_images")) return null;
  const twitterMedia =
    host === "pbs.twimg.com" && /^\/(media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//.test(path);
  if (!IMAGE_EXT.test(path) && !twitterMedia && !path.endsWith(".image")) return null;
  return url.toString();
}

/**
 * A key that is the same for every size and every re-signed link of one
 * photo: CDNs hand out the same file at several sizes and with fresh expiry
 * parameters, but the file name stays put.
 */
export function imageKey(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop() ?? u.pathname;
    return last.split("~")[0].toLowerCase();
  } catch {
    return url;
  }
}

/**
 * Finds the photo links in a raw ScrapeCreators post (any platform's shape)
 * by walking it, so a field the API adds or renames is still picked up.
 * Profile pictures and avatars are skipped, sizes of the same photo count
 * once, and photos under a comments key are marked as comment photos.
 */
export function extractImages(raw: unknown, platform: SourcePlatform, fromComment = false): ExtractedImage[] {
  const out: ExtractedImage[] = [];
  const seen = new Set<string>();
  const walk = (value: unknown, inComment: boolean, depth: number) => {
    if (depth > 8 || out.length >= MAX_IMAGES_PER_POST || value == null) return;
    if (typeof value === "string") {
      const url = safeImageUrl(value, platform);
      if (!url) return;
      const key = imageKey(url);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ url, fromComment: inComment });
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item, inComment, depth + 1);
      return;
    }
    if (typeof value === "object") {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (SKIP_KEY.test(key)) continue;
        walk(child, inComment || COMMENT_KEY.test(key), depth + 1);
      }
    }
  };
  walk(raw, fromComment, 0);
  // The post's own photos first.
  return [...out.filter((i) => !i.fromComment), ...out.filter((i) => i.fromComment)];
}

/** Merges photo lists, keeping the first of each photo. */
export function mergeImages(...lists: ExtractedImage[][]): ExtractedImage[] {
  const out: ExtractedImage[] = [];
  const seen = new Set<string>();
  for (const img of lists.flat()) {
    const key = imageKey(img.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(img);
    if (out.length >= MAX_IMAGES_PER_POST) break;
  }
  return out;
}
