/**
 * Ingestion sources. Adding a Facebook group is a new entry here.
 *
 * Posts are read through the ScrapeCreators API, which only reaches public
 * groups, so the private groups below are listed but disabled: flipping
 * `enabled` on one would only spend credits on failed requests.
 */
export type Source = {
  id: string;
  name: string;
  kind: "facebook-group";
  groupUrl: string;
  /** How many of the newest posts to read each poll (about 3 per credit). */
  postsPerPoll: number;
  /**
   * The lowest parser confidence that still counts as a sighting. Q&A groups
   * get a higher bar so questions like "is the Balzac scale open?" stay off
   * the map.
   */
  minConfidence: number;
  enabled: boolean;
  /** Why a source is disabled, for whoever reads this list next. */
  note?: string;
};

/** The bar for groups that are mostly sighting reports. */
export const DEFAULT_MIN_CONFIDENCE = 0.4;

export const SOURCES: Source[] = [
  {
    id: "fb-alberta-dot-sting-locations",
    name: "Alberta DOT Sting Locations",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/976539117196331/",
    postsPerPoll: 10,
    minConfidence: DEFAULT_MIN_CONFIDENCE,
    enabled: true,
  },
  {
    id: "fb-ask-the-dot",
    name: "Ask the D.O.T.",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1431602617086496/",
    // Mostly questions, so fewer posts per poll and a stricter bar.
    postsPerPoll: 6,
    minConfidence: 0.6,
    enabled: true,
  },
  {
    id: "fb-alberta-dot-photo-radar-watch",
    name: "Alberta D.O.T and Photo Radar Watch",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1915778425415252/",
    postsPerPoll: 10,
    minConfidence: DEFAULT_MIN_CONFIDENCE,
    enabled: false,
    note: "Private group; ScrapeCreators can't read it.",
  },
  {
    id: "fb-western-canada-dot-watch",
    name: "Western Canada D.o.t Watch",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1440970612815637/",
    postsPerPoll: 10,
    minConfidence: DEFAULT_MIN_CONFIDENCE,
    enabled: false,
    note: "Private group; ScrapeCreators can't read it.",
  },
  {
    id: "fb-southern-alberta-dot-sightings",
    name: "Southern Alberta DOT Sightings",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/1298203218568390/",
    postsPerPoll: 10,
    minConfidence: DEFAULT_MIN_CONFIDENCE,
    enabled: false,
    note: "Private group; ScrapeCreators can't read it.",
  },
];

/** The sources the poller reads. */
export function enabledSources(sources: Source[] = SOURCES): Source[] {
  return sources.filter((s) => s.enabled);
}

export function sourceById(id: string | null | undefined, sources: Source[] = SOURCES): Source | undefined {
  return id ? sources.find((s) => s.id === id) : undefined;
}

/** The group every sighting points people to when there is no post to link. */
export const MAIN_GROUP = SOURCES[0];

/**
 * Whether a parsed post goes on the map for this source. An unknown source
 * gets the default bar.
 */
export function isAcceptedSighting(
  parsed: { is_dot_sighting: boolean; confidence: number },
  source: Pick<Source, "minConfidence"> | undefined,
): boolean {
  return parsed.is_dot_sighting && parsed.confidence >= (source?.minConfidence ?? DEFAULT_MIN_CONFIDENCE);
}

/**
 * Where a sighting's "Facebook" link should go: the original post when we
 * stored its link, a post link rebuilt from its group and numeric id when we
 * didn't (posts ingested before `post_url` existed), and otherwise the group.
 */
export function facebookLinkFor(
  sourceId: string | null,
  postId: string | null,
  postUrl: string | null,
): { href: string; kind: "post" | "group" } | null {
  if (postUrl) return { href: postUrl, kind: "post" };
  const source = sourceById(sourceId);
  if (!source) return null;
  if (postId && /^\d+$/.test(postId)) {
    return { href: new URL(`posts/${postId}/`, source.groupUrl).toString(), kind: "post" };
  }
  return { href: source.groupUrl, kind: "group" };
}
