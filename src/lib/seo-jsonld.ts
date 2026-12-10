import { SITE_ALTERNATE_NAMES, SITE_DESCRIPTION, SITE_FAQS, SITE_NAME, SITE_URL } from "@/lib/site";

export type JsonLdObject = Record<string, unknown>;

/**
 * Safely serializes JSON-LD for embedding inside a `<script type="application/ld+json">` tag.
 * Escapes `<` as `\u003c` per Next.js JSON-LD security guidelines to prevent script breakout.
 */
export function serializeJsonLd(data: JsonLdObject): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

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
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        alternateName: [...SITE_ALTERNATE_NAMES],
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        applicationCategory: "NavigationApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires JavaScript for the interactive map",
        inLanguage: "en-CA",
        isAccessibleForFree: true,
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
          "Live Google Earth and Google My Maps KML feed",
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
        isAccessibleForFree: true,
        temporalCoverage: "PT12H",
        spatialCoverage: {
          "@type": "Place",
          name: "Alberta, Canada",
          geo: {
            "@type": "GeoShape",
            box: "49.0 -120.0 60.0 -110.0",
          },
        },
        distribution: [
          {
            "@type": "DataDownload",
            encodingFormat: "application/vnd.google-earth.kml+xml",
            contentUrl: `${SITE_URL}/sightings.kml`,
            name: "Alberta DOT Live Sightings KML Feed",
          },
        ],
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
