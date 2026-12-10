/**
 * Ingestion sources. Adding a source is a new entry here.
 *
 * Posts are read through the ScrapeCreators API, which only reaches public
 * groups; the private ones in the spec (Southern Alberta DOT Sightings,
 * Alberta D.O.T and Photo Radar Watch) can't be added this way. "Ask the
 * D.O.T." is Q&A rather than sightings.
 */
export type Source = {
  id: string;
  name: string;
  kind: "facebook-group";
  groupUrl: string;
  /** How many of the newest posts to read each poll. */
  postsPerPoll: number;
  enabled: boolean;
};

export const SOURCES: Source[] = [
  {
    id: "fb-alberta-dot-sting-locations",
    name: "Alberta DOT Sting Locations",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/976539117196331/",
    postsPerPoll: 10,
    enabled: true,
  },
];

/** The group every sighting points people to when there is no post to link. */
export const MAIN_GROUP = SOURCES[0];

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
  const source = SOURCES.find((s) => s.id === sourceId);
  if (!source) return null;
  if (postId && /^\d+$/.test(postId)) {
    return { href: new URL(`posts/${postId}/`, source.groupUrl).toString(), kind: "post" };
  }
  return { href: source.groupUrl, kind: "group" };
}
