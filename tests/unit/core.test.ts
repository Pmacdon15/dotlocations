import { describe, expect, it } from "vitest";
import {
  distanceMeters,
  googleMapsUrl,
  isInAlberta,
  isNorthUp,
  normalizeHeading,
  northArrowLabel,
  northArrowRotation,
} from "@/lib/geo";
import { mentionsAlbertaRoad, shouldParsePost } from "@/lib/ingest/prefilter";
import { buildKml } from "@/lib/kml";
import { ACTIVE_FOR_MS, sightingState, timeAgo, VISIBLE_FOR_MS } from "@/lib/lifecycle";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-09T18:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("sighting lifecycle", () => {
  it("is active for the first 4 hours", () => {
    expect(sightingState(ago(0), NOW)).toBe("active");
    expect(sightingState(ago(ACTIVE_FOR_MS - 1), NOW)).toBe("active");
  });
  it("is unconfirmed from 4 to 12 hours", () => {
    expect(sightingState(ago(ACTIVE_FOR_MS), NOW)).toBe("unconfirmed");
    expect(sightingState(ago(VISIBLE_FOR_MS - 1), NOW)).toBe("unconfirmed");
  });
  it("is gone after 12 hours", () => {
    expect(sightingState(ago(VISIBLE_FOR_MS), NOW)).toBe("gone");
  });
  it("greys out while anyone says Not there, but still times out at 12 hours", () => {
    expect(sightingState(ago(0), NOW, 0)).toBe("active");
    expect(sightingState(ago(0), NOW, 1)).toBe("unconfirmed");
    expect(sightingState(ago(0), NOW, 3)).toBe("unconfirmed");
    expect(sightingState(ago(VISIBLE_FOR_MS), NOW, 1)).toBe("gone");
  });
  it("formats ages", () => {
    expect(timeAgo(ago(30_000), NOW)).toBe("just now");
    expect(timeAgo(ago(5 * 60_000), NOW)).toBe("5 min ago");
    expect(timeAgo(ago(2 * HOUR + 15 * 60_000), NOW)).toBe("2 h 15 min ago");
  });
});

describe("geo", () => {
  it("knows Alberta", () => {
    expect(isInAlberta(51.0447, -114.0719)).toBe(true); // Calgary
    expect(isInAlberta(53.5461, -113.4938)).toBe(true); // Edmonton
    expect(isInAlberta(52.1332, -106.67)).toBe(false); // Saskatoon
    expect(isInAlberta(49.2827, -123.1207)).toBe(false); // Vancouver
  });
  it("measures distance", () => {
    const d = distanceMeters({ lat: 51.0, lng: -114.0 }, { lat: 51.0045, lng: -114.0 });
    expect(d).toBeGreaterThan(480);
    expect(d).toBeLessThan(520);
  });
  it("builds a Google Maps link", () => {
    expect(googleMapsUrl(51.0447, -114.0719)).toBe(
      "https://www.google.com/maps/search/?api=1&query=51.044700,-114.071900",
    );
  });
  it("normalizes map heading and computes north-arrow orientation", () => {
    expect(normalizeHeading(0)).toBe(0);
    expect(normalizeHeading(-0)).toBe(0);
    expect(normalizeHeading(360)).toBe(0);
    expect(normalizeHeading(-90)).toBe(270);
    expect(normalizeHeading(450)).toBe(90);
    expect(normalizeHeading(undefined)).toBe(0);
    expect(normalizeHeading(Number.NaN)).toBe(0);

    expect(isNorthUp(0, 0)).toBe(true);
    expect(isNorthUp(0.4, 0)).toBe(true);
    expect(isNorthUp(359.6, 0)).toBe(true);
    expect(isNorthUp(15, 0)).toBe(false);
    expect(isNorthUp(0, 45)).toBe(false);

    expect(northArrowRotation(0)).toBe(0);
    expect(northArrowRotation(90)).toBe(-90);
    expect(northArrowRotation(-45)).toBe(-315);

    expect(northArrowLabel(0, 0)).toBe("North is up — click to reset map orientation");
    expect(northArrowLabel(90, 0)).toBe("Map rotated 90° — click to reset north");
    expect(northArrowLabel(359.4, 0)).toBe("Map rotated 359° — click to reset north");
    expect(northArrowLabel(0, 30)).toBe("Map is tilted — click to reset to top-down north");
  });
});

describe("prefilter", () => {
  it.each([
    "DOT eastbound Glenmore east of Stoney",
    "Scales open hwy 2 sb at Leduc",
    "CVSE pulling in trucks on the QE2 near Red Deer",
    "Hwy 16 west of Edson",
  ])("keeps %s", (text) => expect(mentionsAlbertaRoad(text)).toBe(true));

  it.each(["Anyone know a good mechanic?", "lol", "", null])("skips %s", (text) =>
    expect(mentionsAlbertaRoad(text)).toBe(false),
  );

  it("applies stricter source-aware prefiltering for general and global feeds", () => {
    // Dedicated Alberta DOT group: road alone is enough
    expect(shouldParsePost("WB Glenmore just before Stoney", { dedicatedSightingsFeed: true })).toBe(true);

    // Local general feed (e.g. r/Calgary, #YYCtraffic): needs both DOT enforcement and road/place
    expect(shouldParsePost("Collision on Deerfoot SB at Glenmore", {})).toBe(false);
    expect(shouldParsePost("DOT check stop on Deerfoot SB at Glenmore", {})).toBe(true);
    expect(shouldParsePost("Question about DOT rules in general", {})).toBe(false);

    // Global feed (e.g. r/Truckers, X, TikTok): needs both DOT enforcement and an Alberta place/road
    expect(shouldParsePost("DOT inspection blitz on I-80 in Wyoming", { requireAlbertaContext: true })).toBe(false);
    expect(shouldParsePost("DOT blitz on QE2 south of Red Deer right now", { requireAlbertaContext: true })).toBe(true);
    expect(shouldParsePost("CVSE pulling trucks on Deerfoot NB", { requireAlbertaContext: true })).toBe(true);
  });
});

describe("kml", () => {
  it("includes visible sightings and drops gone ones", () => {
    const kml = buildKml(
      [
        {
          id: "a",
          lat: 51,
          lng: -114,
          label: "Hwy 2 & <Leduc>",
          road: null,
          direction: "SB",
          lastConfirmedAt: ago(HOUR),
          confirmationCount: 2,
        },
        {
          id: "b",
          lat: 52,
          lng: -113,
          label: null,
          road: "Hwy 16",
          direction: null,
          lastConfirmedAt: ago(6 * HOUR),
          confirmationCount: 1,
        },
        {
          id: "c",
          lat: 53,
          lng: -112,
          label: "old",
          road: null,
          direction: null,
          lastConfirmedAt: ago(13 * HOUR),
          confirmationCount: 1,
        },
        {
          id: "d",
          lat: 53,
          lng: -113,
          label: "voted gone",
          road: null,
          direction: null,
          lastConfirmedAt: ago(HOUR),
          confirmationCount: 1,
          notThereVotes: 1,
        },
      ],
      NOW,
    );
    expect(kml).toContain("Hwy 2 &amp; &lt;Leduc&gt; SB");
    expect(kml).toContain("(unconfirmed) Hwy 16");
    expect(kml).toContain("<coordinates>-114,51,0</coordinates>");
    expect(kml).not.toContain(">old<");
    expect(kml).toContain("(unconfirmed) voted gone");
  });
});
