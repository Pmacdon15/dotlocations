/**
 * Ingestion sources polled by `pollSources`. Adding a source is a new
 * entry in `SOURCES`.
 *
 * All sources are read through the ScrapeCreators API (`SCRAPECREATORS_API_KEY`),
 * which only reaches public content. Private Facebook groups from the spec
 * (Alberta D.O.T and Photo Radar Watch ~8,000; Western Canada D.o.t Watch ~6,000;
 * Southern Alberta DOT Sightings ~864) cannot be scraped this way, so they
 * are listed but disabled: flipping `enabled` on one would only spend credits
 * on failed requests.
 */
export type SourcePlatform = "facebook" | "reddit" | "x" | "instagram" | "threads" | "bluesky" | "tiktok";

export const PLATFORM_LABELS: Record<SourcePlatform, string> = {
  facebook: "Facebook",
  reddit: "Reddit",
  x: "X",
  instagram: "Instagram",
  threads: "Threads",
  bluesky: "Bluesky",
  tiktok: "TikTok",
};

type SourceBase = {
  id: string;
  name: string;
  platform: SourcePlatform;
  /** How many of the newest posts to read each poll. */
  postsPerPoll: number;
  /**
   * During the day, poll once every N hours, on Alberta hours divisible by N. The
   * default, 1, also polls at half past, so every half hour. Keeps credit usage proportional to each source's
   * signal quality and priority. Night polls include every enabled source.
   */
  everyPolls?: number;
  /**
   * True when the feed is dedicated to Alberta DOT sightings (posts often name
   * only a highway/cross street without typing "DOT"). Other feeds require an
   * explicit DOT/enforcement keyword in the prefilter.
   */
  dedicatedSightingsFeed?: boolean;
  /**
   * True when the feed is not Alberta-scoped (e.g. r/Truckers, global X/Threads/
   * TikTok/Bluesky search), so the prefilter also requires an Alberta place or
   * named Alberta road before calling Claude.
   */
  requireAlbertaContext?: boolean;
  /**
   * The lowest parser confidence that still counts as a sighting (default
   * `DEFAULT_MIN_CONFIDENCE`). Q&A groups get a higher bar so questions like
   * "is the Balzac scale open?" stay off the map.
   */
  minConfidence?: number;
  enabled: boolean;
  /** Why a source is disabled, for whoever reads this list next. */
  note?: string;
};

/** The bar for sources that are mostly sighting reports. */
export const DEFAULT_MIN_CONFIDENCE = 0.4;

export type FacebookGroupSource = SourceBase & {
  platform: "facebook";
  kind: "facebook-group";
  groupUrl: string;
  /**
   * Also read the group sorted by recent activity each poll, to catch posts the
   * newest-first list leaves out. Roughly doubles the source's credits.
   */
  alsoRecentActivity?: boolean;
};

export type RedditSubredditSearchSource = SourceBase & {
  platform: "reddit";
  kind: "reddit-subreddit-search";
  subreddit: string;
  query: string;
  timeframe?: "hour" | "day" | "week" | "month" | "year" | "all";
};

export type XSearchSource = SourceBase & {
  platform: "x";
  kind: "x-search";
  query: string;
};

export type InstagramHashtagSource = SourceBase & {
  platform: "instagram";
  kind: "instagram-hashtag";
  hashtag: string;
  datePosted?: "last-hour" | "last-day" | "last-week";
};

export type ThreadsSearchSource = SourceBase & {
  platform: "threads";
  kind: "threads-search";
  query: string;
};

export type BlueskySearchSource = SourceBase & {
  platform: "bluesky";
  kind: "bluesky-search";
  query: string;
  datePosted?: "last-hour" | "last-day" | "last-week";
};

export type TikTokSearchSource = SourceBase & {
  platform: "tiktok";
  kind: "tiktok-search";
  query: string;
  datePosted?: "yesterday" | "this-week" | "this-month";
};

export type Source =
  | FacebookGroupSource
  | RedditSubredditSearchSource
  | XSearchSource
  | InstagramHashtagSource
  | ThreadsSearchSource
  | BlueskySearchSource
  | TikTokSearchSource;

const REDDIT_QUERY = 'DOT OR "check stop" OR "commercial vehicle enforcement"';

export const MAIN_GROUP: FacebookGroupSource = {
  id: "fb-alberta-dot-sting-locations",
  name: "Alberta DOT Sting Locations",
  platform: "facebook",
  kind: "facebook-group",
  groupUrl: "https://www.facebook.com/groups/976539117196331/",
  postsPerPoll: 10,
  everyPolls: 1,
  alsoRecentActivity: true,
  dedicatedSightingsFeed: true,
  enabled: true,
};

/**
 * Ordered by signal quality and priority:
 * 1. Primary public Facebook group
 * 2. Reddit subreddit searches (r/Calgary, r/Alberta, r/Edmonton, r/Truckers)
 * 3. X/Twitter searches
 * 4. Secondary public Facebook group (Q&A, lower priority)
 * 5. Instagram / Threads / Bluesky (lower signal, polled every 2h)
 * 6. TikTok (lowest priority, usually posted after the fact, polled every 4h)
 */
export const SOURCES: Source[] = [
  // Facebook (public only)
  MAIN_GROUP,

  // Reddit search
  {
    id: "reddit-calgary",
    name: "r/Calgary",
    platform: "reddit",
    kind: "reddit-subreddit-search",
    subreddit: "Calgary",
    query: REDDIT_QUERY,
    timeframe: "day",
    postsPerPoll: 15,
    everyPolls: 1,
    enabled: true,
  },
  {
    id: "reddit-alberta",
    name: "r/Alberta",
    platform: "reddit",
    kind: "reddit-subreddit-search",
    subreddit: "Alberta",
    query: REDDIT_QUERY,
    timeframe: "day",
    postsPerPoll: 15,
    everyPolls: 1,
    enabled: true,
  },
  {
    id: "reddit-edmonton",
    name: "r/Edmonton",
    platform: "reddit",
    kind: "reddit-subreddit-search",
    subreddit: "Edmonton",
    query: REDDIT_QUERY,
    timeframe: "day",
    postsPerPoll: 15,
    everyPolls: 1,
    enabled: true,
  },
  {
    id: "reddit-truckers",
    name: "r/Truckers",
    platform: "reddit",
    kind: "reddit-subreddit-search",
    subreddit: "Truckers",
    query: REDDIT_QUERY,
    timeframe: "day",
    postsPerPoll: 15,
    everyPolls: 1,
    requireAlbertaContext: true,
    enabled: true,
  },

  // X search
  {
    id: "x-alberta-dot",
    name: "X — Alberta DOT / DOT sting / commercial vehicle check",
    platform: "x",
    kind: "x-search",
    query: '"Alberta DOT" OR "DOT sting" OR "commercial vehicle check"',
    postsPerPoll: 15,
    everyPolls: 1,
    requireAlbertaContext: true,
    enabled: true,
  },
  {
    id: "x-alberta-corridors",
    name: "X — Alberta cities & highways DOT check",
    platform: "x",
    kind: "x-search",
    query:
      '(Calgary OR Edmonton OR "Hwy 2" OR QE2 OR Deerfoot OR Stoney OR Henday OR Yellowhead) ("DOT" OR "check stop" OR "CVSE")',
    postsPerPoll: 15,
    everyPolls: 1,
    requireAlbertaContext: true,
    enabled: true,
  },

  // Facebook (public, Q&A — lower priority)
  {
    id: "fb-ask-the-dot",
    name: "Ask the D.O.T.",
    platform: "facebook",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1431602617086496/",
    // Mostly questions, so fewer posts per poll and a stricter bar.
    postsPerPoll: 5,
    everyPolls: 2,
    minConfidence: 0.6,
    enabled: true,
  },

  // Facebook (private — ScrapeCreators can't read these)
  {
    id: "fb-alberta-dot-photo-radar-watch",
    name: "Alberta D.O.T and Photo Radar Watch",
    platform: "facebook",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1915778425415252/",
    postsPerPoll: 10,
    enabled: false,
    note: "Private group; ScrapeCreators can't read it.",
  },
  {
    id: "fb-western-canada-dot-watch",
    name: "Western Canada D.o.t Watch",
    platform: "facebook",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1440970612815637/",
    postsPerPoll: 10,
    enabled: false,
    note: "Private group; ScrapeCreators can't read it.",
  },
  {
    id: "fb-southern-alberta-dot-sightings",
    name: "Southern Alberta DOT Sightings",
    platform: "facebook",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1298203218568390/",
    postsPerPoll: 10,
    enabled: false,
    note: "Private group; ScrapeCreators can't read it.",
  },

  // Instagram (lower signal)
  {
    id: "ig-hashtag-albertadot",
    name: "Instagram #AlbertaDOT",
    platform: "instagram",
    kind: "instagram-hashtag",
    hashtag: "AlbertaDOT",
    datePosted: "last-day",
    postsPerPoll: 10,
    everyPolls: 2,
    enabled: false,
    note: "ScrapeCreators returns 404 (no results) on every poll; it added nothing.",
  },
  {
    id: "ig-hashtag-yyctraffic",
    name: "Instagram #YYCtraffic",
    platform: "instagram",
    kind: "instagram-hashtag",
    hashtag: "YYCtraffic",
    datePosted: "last-day",
    postsPerPoll: 10,
    everyPolls: 2,
    enabled: true,
  },
  {
    id: "ig-hashtag-yegtraffic",
    name: "Instagram #YEGtraffic",
    platform: "instagram",
    kind: "instagram-hashtag",
    hashtag: "YEGtraffic",
    datePosted: "last-day",
    postsPerPoll: 10,
    everyPolls: 2,
    enabled: true,
  },
  {
    id: "ig-hashtag-dotsting",
    name: "Instagram #DOTsting",
    platform: "instagram",
    kind: "instagram-hashtag",
    hashtag: "DOTsting",
    datePosted: "last-day",
    postsPerPoll: 10,
    everyPolls: 2,
    requireAlbertaContext: true,
    enabled: false,
    note: "ScrapeCreators returns 404 (no results) on every poll; it added nothing.",
  },

  // Threads (lower signal)
  {
    id: "threads-alberta-dot",
    name: "Threads — Alberta DOT",
    platform: "threads",
    kind: "threads-search",
    query: "Alberta DOT",
    postsPerPoll: 10,
    everyPolls: 2,
    requireAlbertaContext: true,
    enabled: true,
  },
  {
    id: "threads-dot-sting",
    name: "Threads — DOT sting",
    platform: "threads",
    kind: "threads-search",
    query: "DOT sting",
    postsPerPoll: 10,
    everyPolls: 2,
    requireAlbertaContext: true,
    enabled: true,
  },
  {
    id: "threads-yyctraffic",
    name: "Threads — #YYCtraffic",
    platform: "threads",
    kind: "threads-search",
    query: "YYCtraffic",
    postsPerPoll: 10,
    everyPolls: 2,
    enabled: true,
  },
  {
    id: "threads-yegtraffic",
    name: "Threads — #YEGtraffic",
    platform: "threads",
    kind: "threads-search",
    query: "YEGtraffic",
    postsPerPoll: 10,
    everyPolls: 2,
    enabled: true,
  },

  // Bluesky (lower signal, via Google-indexed public bsky.app posts)
  {
    id: "bsky-alberta-dot",
    name: "Bluesky — Alberta DOT & traffic",
    platform: "bluesky",
    kind: "bluesky-search",
    query: 'site:bsky.app/profile ("#AlbertaDOT" OR "#YYCtraffic" OR "#YEGtraffic" OR "DOT sting" OR "Alberta DOT")',
    datePosted: "last-day",
    postsPerPoll: 10,
    everyPolls: 2,
    requireAlbertaContext: true,
    enabled: false,
    note: "ScrapeCreators returns 404 (no results) on every poll; it added nothing.",
  },

  // TikTok (lowest priority — usually posted after the fact)
  {
    id: "tiktok-alberta-dot",
    name: "TikTok — Alberta DOT",
    platform: "tiktok",
    kind: "tiktok-search",
    query: "Alberta DOT",
    datePosted: "yesterday",
    postsPerPoll: 10,
    everyPolls: 4,
    requireAlbertaContext: true,
    enabled: true,
  },
  {
    id: "tiktok-dot-sting",
    name: "TikTok — Alberta DOT sting",
    platform: "tiktok",
    kind: "tiktok-search",
    query: "Alberta DOT sting",
    datePosted: "yesterday",
    postsPerPoll: 10,
    everyPolls: 4,
    requireAlbertaContext: true,
    enabled: true,
  },
];

/** The sources the poller reads. */
export function enabledSources(sources: Source[] = SOURCES): Source[] {
  return sources.filter((s) => s.enabled);
}

/** The enabled public Facebook groups, for linking people to them. */
export function enabledFacebookGroups(sources: Source[] = SOURCES): FacebookGroupSource[] {
  return enabledSources(sources).filter((s): s is FacebookGroupSource => s.kind === "facebook-group");
}

/** Public web URL where someone can browse the feed or search we monitor for `source`. */
export function sourceBrowseUrl(source: Source): string {
  switch (source.kind) {
    case "facebook-group":
      return source.groupUrl;
    case "reddit-subreddit-search": {
      const url = new URL(`https://www.reddit.com/r/${encodeURIComponent(source.subreddit)}/search/`);
      url.searchParams.set("q", source.query);
      url.searchParams.set("restrict_sr", "1");
      url.searchParams.set("sort", "new");
      return url.toString();
    }
    case "x-search": {
      const url = new URL("https://x.com/search");
      url.searchParams.set("q", source.query);
      url.searchParams.set("f", "live");
      return url.toString();
    }
    case "instagram-hashtag": {
      const tag = source.hashtag.replace(/^#+/, "");
      return `https://www.instagram.com/explore/tags/${encodeURIComponent(tag)}/`;
    }
    case "threads-search": {
      const url = new URL("https://www.threads.com/search");
      url.searchParams.set("q", source.query);
      return url.toString();
    }
    case "bluesky-search": {
      const query = source.query.replace(/^site:\S+\s*/i, "").trim();
      const url = new URL("https://bsky.app/search");
      url.searchParams.set("q", query || source.query);
      return url.toString();
    }
    case "tiktok-search": {
      const url = new URL("https://www.tiktok.com/search");
      url.searchParams.set("q", source.query);
      return url.toString();
    }
  }
}

export type MonitoredSourceLink = {
  id: string;
  label: string;
  name: string;
  href: string;
  platform: SourcePlatform;
  platformLabel: string;
};

export type MonitoredSourceGroup = {
  platform: SourcePlatform;
  platformLabel: string;
  sources: MonitoredSourceLink[];
};

function shortSourceLabel(source: Source): string {
  const platformLabel = PLATFORM_LABELS[source.platform];
  for (const prefix of [`${platformLabel} — `, `${platformLabel} - `, `${platformLabel} `]) {
    if (source.name.startsWith(prefix)) {
      const trimmed = source.name.slice(prefix.length).trim();
      if (trimmed) return trimmed;
    }
  }
  return source.name;
}

/**
 * Enabled social sources grouped by platform (in priority order of first
 * appearance in `sources`), each with a direct public link.
 */
export function enabledSourcesByPlatform(sources: Source[] = SOURCES): MonitoredSourceGroup[] {
  const groups = new Map<SourcePlatform, MonitoredSourceGroup>();
  for (const source of enabledSources(sources)) {
    const platformLabel = PLATFORM_LABELS[source.platform];
    let group = groups.get(source.platform);
    if (!group) {
      group = { platform: source.platform, platformLabel, sources: [] };
      groups.set(source.platform, group);
    }
    group.sources.push({
      id: source.id,
      label: shortSourceLabel(source),
      name: source.name,
      href: sourceBrowseUrl(source),
      platform: source.platform,
      platformLabel,
    });
  }
  return Array.from(groups.values());
}

export function sourceById(id: string | null | undefined, sources: Source[] = SOURCES): Source | undefined {
  return id ? sources.find((s) => s.id === id) : undefined;
}

/**
 * Whether a parsed post goes on the map for this source. An unknown source
 * gets the default bar.
 */
export function isAcceptedSighting(
  parsed: { is_dot_sighting: boolean; confidence: number },
  source: Pick<SourceBase, "minConfidence"> | undefined,
): boolean {
  return parsed.is_dot_sighting && parsed.confidence >= (source?.minConfidence ?? DEFAULT_MIN_CONFIDENCE);
}

/** True when a parsed post says a known scale is open or closed, confidently enough for `source`. */
export function isAcceptedScaleReport(
  parsed: { scale_id: string | null; scale_status: "open" | "closed" | null; confidence: number },
  source: Pick<SourceBase, "minConfidence"> | undefined,
): boolean {
  return (
    parsed.scale_id !== null &&
    parsed.scale_status !== null &&
    parsed.confidence >= (source?.minConfidence ?? DEFAULT_MIN_CONFIDENCE)
  );
}

/**
 * Polling follows Alberta time (whatever UTC offset the runtime's tzdata gives): every
 * half hour from 6 am to 6 pm, then every 4 hours overnight (10 pm and 2 am).
 * The cron in `vercel.json` fires every half hour and skips the times that
 * aren't on this schedule.
 */
export const POLL_TIME_ZONE = "America/Edmonton";
const DAY_FIRST_HOUR = 6;
const DAY_LAST_HOUR = 18;
const NIGHT_POLL_HOURS = [22, 2];

/** The hour (0–23) in Alberta at `date`. */
export function albertaHour(date: Date): number {
  const hour = new Intl.DateTimeFormat("en-CA", { timeZone: POLL_TIME_ZONE, hour: "numeric", hourCycle: "h23" })
    .formatToParts(date)
    .find((p) => p.type === "hour")?.value;
  return Number(hour) % 24;
}

/** True for daytime hours (6 am–6 pm, Alberta time), when polls are half-hourly. */
export function isDaytimeHour(hour: number): boolean {
  return hour >= DAY_FIRST_HOUR && hour <= DAY_LAST_HOUR;
}

/**
 * True when a poll runs at this Alberta hour: every daytime hour, plus 10 pm
 * and 2 am. With `halfPast`, whether one runs at half past it: 6:30 am–5:30 pm.
 */
export function isPollHour(hour: number, halfPast = false): boolean {
  if (halfPast) return isDaytimeHour(hour) && hour < DAY_LAST_HOUR;
  return isDaytimeHour(hour) || NIGHT_POLL_HOURS.includes(hour);
}

/**
 * True when `source` should be polled at this Alberta hour. In the daytime each
 * source keeps its `everyPolls` cadence (every half hour, every 2 h, every 4 h);
 * only top-priority sources (`everyPolls` 1) are read at half past. Night polls
 * are already 4 hours apart, so every enabled source is polled then.
 */
export function shouldPollSource(source: Source, hour: number, halfPast = false): boolean {
  if (!source.enabled || !isPollHour(hour, halfPast)) return false;
  if (!isDaytimeHour(hour)) return true;
  const interval = Math.max(1, Math.floor(source.everyPolls ?? 1));
  if (halfPast) return interval === 1;
  return hour % interval === 0;
}

export type SourceLink = {
  href: string;
  kind: "post" | "group";
  platform: SourcePlatform;
  platformLabel: string;
};

/**
 * Where a sighting's source link should go: the original post when we stored
 * its link, a rebuilt post/group link for legacy Facebook rows ingested before
 * `post_url` existed, or a subreddit link for Reddit rows without a post URL.
 */
export function sourceLinkFor(
  sourceId: string | null,
  postId: string | null,
  postUrl: string | null,
): SourceLink | null {
  const source = sourceById(sourceId);
  if (postUrl) {
    const platform = source?.platform ?? inferPlatformFromUrl(postUrl) ?? "facebook";
    return {
      href: postUrl,
      kind: "post",
      platform,
      platformLabel: PLATFORM_LABELS[platform],
    };
  }
  if (!source) return null;
  if (source.kind === "facebook-group") {
    if (postId && /^\d+$/.test(postId)) {
      return {
        href: new URL(`posts/${postId}/`, source.groupUrl).toString(),
        kind: "post",
        platform: "facebook",
        platformLabel: PLATFORM_LABELS.facebook,
      };
    }
    return {
      href: source.groupUrl,
      kind: "group",
      platform: "facebook",
      platformLabel: PLATFORM_LABELS.facebook,
    };
  }
  if (source.kind === "reddit-subreddit-search") {
    return {
      href: `https://www.reddit.com/r/${encodeURIComponent(source.subreddit)}/`,
      kind: "group",
      platform: "reddit",
      platformLabel: PLATFORM_LABELS.reddit,
    };
  }
  return null;
}

/** Backwards-compatible wrapper for callers expecting `{ href, kind }`. */
export function facebookLinkFor(
  sourceId: string | null,
  postId: string | null,
  postUrl: string | null,
): { href: string; kind: "post" | "group" } | null {
  const link = sourceLinkFor(sourceId, postId, postUrl);
  return link ? { href: link.href, kind: link.kind } : null;
}

function inferPlatformFromUrl(raw: string): SourcePlatform | null {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com") return "facebook";
    if (host === "reddit.com" || host.endsWith(".reddit.com") || host === "redd.it") return "reddit";
    if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) {
      return "x";
    }
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (
      host === "threads.net" ||
      host.endsWith(".threads.net") ||
      host === "threads.com" ||
      host.endsWith(".threads.com")
    ) {
      return "threads";
    }
    if (host === "bsky.app" || host.endsWith(".bsky.app")) return "bluesky";
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
    return null;
  } catch {
    return null;
  }
}
