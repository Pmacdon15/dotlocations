import { describe, expect, it } from "vitest";
import { MAIN_GROUP, facebookLinkFor } from "@/lib/ingest/sources";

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
