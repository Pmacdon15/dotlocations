/**
 * Ingestion sources. Adding a source is a new entry here.
 *
 * Posts are read with Playwright (headless Chromium). Public groups work logged
 * out; the private ones in the spec (Southern Alberta DOT Sightings, Alberta
 * D.O.T and Photo Radar Watch) would need FACEBOOK_COOKIES from an account
 * that is a member. "Ask the D.O.T." is Q&A rather than sightings.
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
