/**
 * Ingestion sources. Adding a source is a new entry here.
 *
 * Only public groups are readable without a logged-in account. The others in
 * the spec (Southern Alberta DOT Sightings, Alberta D.O.T and Photo Radar
 * Watch) are private; "Ask the D.O.T." is Q&A rather than sightings.
 */
export type Source = {
  id: string;
  name: string;
  kind: "facebook-group";
  groupUrl: string;
  /** ScrapeCreators returns ~3 posts per page and bills 1 credit per page. */
  pagesPerPoll: number;
  enabled: boolean;
};

export const SOURCES: Source[] = [
  {
    id: "fb-alberta-dot-sting-locations",
    name: "Alberta DOT Sting Locations",
    kind: "facebook-group",
    groupUrl: "https://www.facebook.com/groups/976539117196331/",
    pagesPerPoll: 3,
    enabled: true,
  },
];
