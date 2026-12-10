import { describe, expect, it } from "vitest";
import {
  DEFAULT_MIN_CONFIDENCE,
  MAIN_GROUP,
  SOURCES,
  type Source,
  enabledSources,
  facebookLinkFor,
  isAcceptedSighting,
  sourceById,
} from "@/lib/ingest/sources";

const SOURCE = MAIN_GROUP.id;

describe("facebookLinkFor", () => {
  it("uses the stored post link", () => {
    expect(facebookLinkFor(SOURCE, "123", "https://www.facebook.com/groups/1/posts/9/")).toEqual({
      href: "https://www.facebook.com/groups/1/posts/9/",
      kind: "post",
    });
  });
  it("rebuilds a post link from a numeric id when none was stored", () => {
    expect(facebookLinkFor(SOURCE, "4242", null)).toEqual({
      href: `${MAIN_GROUP.groupUrl}posts/4242/`,
      kind: "post",
    });
  });
  it("falls back to the group when the post id isn't numeric", () => {
    expect(facebookLinkFor(SOURCE, "abc:def", null)).toEqual({ href: MAIN_GROUP.groupUrl, kind: "group" });
  });
  it("has no link for sightings that never came from Facebook", () => {
    expect(facebookLinkFor(null, null, null)).toBeNull();
    expect(facebookLinkFor("unknown-source", "1", null)).toBeNull();
  });
});

describe("SOURCES config", () => {
  it("has unique ids and group URLs", () => {
    expect(new Set(SOURCES.map((s) => s.id)).size).toBe(SOURCES.length);
    expect(new Set(SOURCES.map((s) => s.groupUrl)).size).toBe(SOURCES.length);
  });

  it("uses https Facebook group URLs ending in a slash, so post links resolve under them", () => {
    for (const s of SOURCES) {
      expect(s.groupUrl).toMatch(/^https:\/\/www\.facebook\.com\/groups\/\d+\/$/);
    }
  });

  it("keeps sane per-source settings", () => {
    for (const s of SOURCES) {
      expect(s.postsPerPoll).toBeGreaterThan(0);
      expect(s.postsPerPoll).toBeLessThanOrEqual(30);
      expect(s.minConfidence).toBeGreaterThanOrEqual(0);
      expect(s.minConfidence).toBeLessThanOrEqual(1);
    }
  });

  it("explains every disabled source", () => {
    for (const s of SOURCES.filter((s) => !s.enabled)) expect(s.note).toBeTruthy();
  });

  it("keeps the original group first and enabled, since ids in the database point at it", () => {
    expect(MAIN_GROUP.id).toBe("fb-alberta-dot-sting-locations");
    expect(MAIN_GROUP.enabled).toBe(true);
  });

  it("polls both public groups", () => {
    expect(enabledSources().map((s) => s.id)).toEqual(["fb-alberta-dot-sting-locations", "fb-ask-the-dot"]);
  });
});

describe("enabledSources and sourceById", () => {
  const list: Source[] = [
    { ...MAIN_GROUP, id: "a", enabled: true },
    { ...MAIN_GROUP, id: "b", enabled: false },
  ];
  it("keeps only enabled sources", () => expect(enabledSources(list).map((s) => s.id)).toEqual(["a"]));
  it("finds a source by id, disabled or not", () => {
    expect(sourceById("b", list)?.id).toBe("b");
    expect(sourceById("zzz", list)).toBeUndefined();
    expect(sourceById(null, list)).toBeUndefined();
  });
});

describe("facebookLinkFor with several groups", () => {
  it("rebuilds post links under the post's own group", () => {
    const ask = SOURCES.find((s) => s.id === "fb-ask-the-dot") ?? MAIN_GROUP;
    expect(facebookLinkFor(ask.id, "77", null)).toEqual({ href: `${ask.groupUrl}posts/77/`, kind: "post" });
    expect(facebookLinkFor(ask.id, null, null)).toEqual({ href: ask.groupUrl, kind: "group" });
  });
});

describe("isAcceptedSighting", () => {
  const strict = { minConfidence: 0.6 };
  it("rejects anything the parser says isn't a sighting", () =>
    expect(isAcceptedSighting({ is_dot_sighting: false, confidence: 1 }, strict)).toBe(false));
  it("applies the source's own bar", () => {
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: 0.5 }, strict)).toBe(false);
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: 0.6 }, strict)).toBe(true);
  });
  it("uses the default bar for an unknown source", () => {
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: DEFAULT_MIN_CONFIDENCE }, undefined)).toBe(true);
    expect(isAcceptedSighting({ is_dot_sighting: true, confidence: 0.39 }, undefined)).toBe(false);
  });
  it("holds Ask the D.O.T. to a stricter bar than the sightings group", () => {
    expect(sourceById("fb-ask-the-dot")?.minConfidence).toBeGreaterThan(MAIN_GROUP.minConfidence);
  });
});
