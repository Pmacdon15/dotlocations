import type { Metadata } from "next";

// Canonical origin. It must match the primary domain in Vercel: the apex
// (abdotwatch.com) 308-redirects to www, so canonicals, the sitemap and
// robots.txt must use www, or Google reports "Page with redirect" and won't index.
export const SITE_URL = "https://www.abdotwatch.com";
export const SITE_DOMAIN = "abdotwatch.com";
export const SITE_NAME = "AB DOT Watch";
export const SITE_ALTERNATE_NAMES = ["Alberta DOT Locations", "Alberta DOT Watch", "Alberta CVSE Locations"] as const;
export const SITE_TITLE = "Alberta DOT Locations — Live Map & Weigh Scales | AB DOT Watch";
export const SITE_DESCRIPTION =
  "Live map of Alberta DOT locations, CVSE roadside checks, and open/closed weigh scales across Alberta highways. Anonymous real-time sightings and alerts.";
export const SITE_OG_ALT = "Alberta DOT Locations — Live Map & Weigh Scales | AB DOT Watch (abdotwatch.com)";

export const SITE_KEYWORDS = [
  "Alberta DOT locations",
  "Alberta DOT check locations",
  "Alberta DOT sting locations",
  "Alberta DOT sightings",
  "AB DOT Watch",
  "Alberta DOT watch",
  "Alberta CVSE locations",
  "Alberta DOT map",
  "commercial vehicle enforcement Alberta",
  "Alberta Sheriff Highway Patrol",
  "Alberta weigh scales",
  "Alberta weigh scales open",
  "Alberta scale status",
  "Alberta inspection stations",
  "Alberta portable scales",
  "Alberta DOT blitz",
  "QE2 DOT checks",
  "Highway 2 DOT Alberta",
  "Highway 1 DOT Alberta",
  "Highway 16 DOT Alberta",
  "Highway 63 DOT Alberta",
  "Calgary DOT locations",
  "Edmonton DOT locations",
  "Red Deer DOT checks",
  "Lethbridge DOT locations",
  "Grande Prairie DOT locations",
  "Fort McMurray DOT locations",
  "Medicine Hat DOT locations",
  "Alberta trucking map",
  "live DOT sightings Alberta",
];

export type FaqItem = {
  question: string;
  answer: string;
};

export const SITE_FAQS: readonly FaqItem[] = [
  {
    question: "How long do Alberta DOT and CVSE sightings stay on the map?",
    answer:
      'Red pins were reported or confirmed within the last 4 hours. Grey pins are unconfirmed (4 to 12 hours old, or marked "Not there"). After 12 hours without a new confirmation, sightings automatically disappear. Any new report within 500 metres or a "Still there" tap restarts the timer.',
  },
  {
    question: "Are DOT sighting reports anonymous?",
    answer:
      "Yes. Anyone can report, confirm, or adjust a sighting with no account and no location sharing required. Other visitors only ever see the pin location, road direction, optional note, and timestamp — never who submitted it.",
  },
  {
    question: "How do I navigate to a DOT pin or scale in Google Maps?",
    answer:
      'Every sighting card and scale popup has an "Open in Google Maps" link that drops a pin on the spot, ready to navigate.',
  },
  {
    question: "How do the weigh scale icons work?",
    answer:
      'The square icons are Alberta\'s fixed commercial vehicle scales: the staffed vehicle inspection stations and the unstaffed scale sites from the Government of Alberta\'s official station list. Tap one and choose "It\'s open" or "It\'s closed" when you pass it. Green means someone reported it open in the last 3 hours (with a red outline when it is a staffed inspection station), dark means closed, and white means nobody has said. Posts like "Balzac scales open" from the social groups we monitor count too. Reports from the last 90 days build each scale\'s usual hours, so you can see when it tends to be open.',
  },
  {
    question: "Which Alberta highways and cities does AB DOT Watch cover?",
    answer:
      "AB DOT Watch covers commercial vehicle check and scale sightings across all of Alberta, including Highway 2 (QE2), Highway 1 (Trans-Canada), Highway 16 (Yellowhead), Highway 43, Highway 63, Calgary, Edmonton, Red Deer, Lethbridge, Medicine Hat, Grande Prairie, and Fort McMurray.",
  },
  {
    question: "Is AB DOT Watch affiliated with Alberta Transportation or CVSE?",
    answer:
      "No. AB DOT Watch is an independent, community-powered map provided for information only. We do not condone avoiding inspection stations or scales — always obey traffic laws, stop when directed, and keep your vehicle compliant.",
  },
];

export function buildPageMetadata(input: {
  title: string;
  description: string;
  path: `/${string}`;
  keywords?: string[];
}): Metadata {
  const fullTitle = `${input.title} | ${SITE_NAME}`;
  return {
    title: input.title,
    description: input.description,
    ...(input.keywords ? { keywords: input.keywords } : {}),
    alternates: { canonical: input.path },
    openGraph: {
      type: "website",
      locale: "en_CA",
      url: `${SITE_URL}${input.path}`,
      siteName: SITE_NAME,
      title: fullTitle,
      description: input.description,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: SITE_OG_ALT,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: input.description,
      images: [
        {
          url: "/twitter-image",
          width: 1200,
          height: 630,
          alt: SITE_OG_ALT,
        },
      ],
    },
  };
}
