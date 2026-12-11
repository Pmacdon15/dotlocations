import type { Metadata } from "next";

export const SITE_URL = "https://abdotwatch.com";
export const SITE_DOMAIN = "abdotwatch.com";
export const SITE_NAME = "AB DOT Watch";
export const SITE_ALTERNATE_NAMES = ["Alberta DOT Watch", "Alberta DOT Locations"] as const;
export const SITE_TITLE = "AB DOT Watch — Live Alberta DOT & CVSE Check Locations Map";
export const SITE_DESCRIPTION =
  "Live community map of DOT, CVSE, commercial vehicle inspection, and weigh scale check locations across Alberta highways. Anonymous real-time sightings and live KML feed.";
export const SITE_OG_ALT = "AB DOT Watch — Live Alberta DOT & CVSE Check Locations Map (abdotwatch.com)";

export const SITE_KEYWORDS = [
  "Alberta DOT locations",
  "AB DOT Watch",
  "Alberta DOT watch",
  "Alberta CVSE locations",
  "Alberta DOT map",
  "commercial vehicle enforcement Alberta",
  "Alberta weigh scales",
  "Alberta inspection stations",
  "QE2 DOT checks",
  "Highway 2 DOT Alberta",
  "Calgary DOT locations",
  "Edmonton DOT locations",
  "Red Deer DOT checks",
  "Alberta trucking map",
  "live DOT sightings Alberta",
  "Alberta DOT KML",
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
    question: "How do I view live Alberta DOT pins in Google Maps or Google Earth?",
    answer:
      'Every sighting card includes a direct "Open in Google Maps" link, and you can subscribe to the live KML feed at https://abdotwatch.com/sightings.kml in Google My Maps or Google Earth.',
  },
  {
    question: "How do the weigh scale icons work?",
    answer:
      'The square icons are Alberta\'s fixed commercial vehicle scales: the staffed vehicle inspection stations and the unstaffed scale sites from the Government of Alberta\'s official station list. Tap one and choose "It\'s open" or "It\'s closed" when you pass it. Green means someone reported it open in the last 3 hours, dark means closed, and white means nobody has said. Posts like "Balzac scales open" from the social groups we monitor count too. Reports from the last 90 days build each scale\'s usual hours, so you can see when it tends to be open.',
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

export function buildPageMetadata(input: { title: string; description: string; path: `/${string}` }): Metadata {
  const fullTitle = `${input.title} | ${SITE_NAME}`;
  return {
    title: input.title,
    description: input.description,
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
