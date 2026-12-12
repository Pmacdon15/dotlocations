import { SCALE_KIND_LABELS, SCALES, scaleTitle } from "@/lib/scales";
import { SITE_ALTERNATE_NAMES, SITE_DESCRIPTION, SITE_FAQS, SITE_KEYWORDS, SITE_NAME, SITE_URL } from "@/lib/site";

export type JsonLdObject = Record<string, unknown>;

/**
 * Safely serializes JSON-LD for embedding inside a `<script type="application/ld+json">` tag.
 * Escapes `<` as `\u003c` per Next.js JSON-LD security guidelines to prevent script breakout.
 */
export function serializeJsonLd(data: JsonLdObject): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** The site itself, as the organization that runs it and publishes its data. */
export function buildOrganizationJsonLd(): JsonLdObject {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/icons/icon-512.png`,
  };
}

/**
 * Where the terms of use for the sightings data live. The site has no open-data
 * licence, so this points at the Terms of Service rather than granting one.
 */
export const DATASET_LICENSE_URL = `${SITE_URL}/terms`;

export function buildSiteJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        alternateName: [...SITE_ALTERNATE_NAMES],
        description: SITE_DESCRIPTION,
        inLanguage: "en-CA",
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      buildOrganizationJsonLd(),
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        alternateName: [...SITE_ALTERNATE_NAMES],
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        keywords: SITE_KEYWORDS.join(", "),
        applicationCategory: "NavigationApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires JavaScript for the interactive map",
        inLanguage: "en-CA",
        isAccessibleForFree: true,
        publisher: { "@id": `${SITE_URL}/#organization` },
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "CAD",
        },
        areaServed: {
          "@type": "AdministrativeArea",
          name: "Alberta",
          addressCountry: "CA",
        },
        featureList: [
          "Live map of DOT and CVSE check locations across Alberta",
          "Anonymous community reporting with no account required",
          "12-hour automatic sighting lifecycle with live confirmation votes",
          "Open/closed status and usual hours for Alberta weigh scales",
        ],
      },
    ],
  };
}

export function buildHomeJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Dataset",
        "@id": `${SITE_URL}/#sightings-dataset`,
        name: "Alberta DOT & CVSE Live Sightings",
        description:
          "Real-time community-reported commercial vehicle inspection, DOT, and CVSE check locations across Alberta highways over a rolling 12-hour window.",
        url: SITE_URL,
        inLanguage: "en-CA",
        keywords: [...SITE_KEYWORDS],
        isAccessibleForFree: true,
        temporalCoverage: "PT12H",
        creator: buildOrganizationJsonLd(),
        publisher: { "@id": `${SITE_URL}/#organization` },
        license: DATASET_LICENSE_URL,
        spatialCoverage: {
          "@type": "Place",
          name: "Alberta, Canada",
          geo: {
            "@type": "GeoShape",
            box: "49.0 -120.0 60.0 -110.0",
          },
        },
      },
    ],
  };
}

export function buildFaqJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${SITE_URL}/faq#faq`,
    url: `${SITE_URL}/faq`,
    mainEntity: SITE_FAQS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildScalesJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${SITE_URL}/scales#scales`,
    name: "Alberta Weigh Scales and Commercial Vehicle Inspection Stations",
    description:
      "Directory of Alberta's fixed staffed vehicle inspection stations (VIS) and unstaffed mobile inspection stations (MIS) with highway locations and live status links.",
    url: `${SITE_URL}/scales`,
    numberOfItems: SCALES.length,
    itemListElement: SCALES.map((scale, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "Place",
        name: scale.name,
        alternateName: scaleTitle(scale),
        description: `${SCALE_KIND_LABELS[scale.kind]}${scale.road ? ` on ${scale.road}` : ""} near ${scale.place}, Alberta.`,
        url: `${SITE_URL}/?scale=${scale.id}`,
        geo: {
          "@type": "GeoCoordinates",
          latitude: scale.lat,
          longitude: scale.lng,
        },
        address: {
          "@type": "PostalAddress",
          addressLocality: scale.place,
          addressRegion: "AB",
          addressCountry: "CA",
        },
      },
    })),
  };
}

export function buildBreadcrumbJsonLd(items: ReadonlyArray<{ name: string; path: string }>): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.path === "/" ? SITE_URL : `${SITE_URL}${item.path}`,
    })),
  };
}
