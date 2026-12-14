import { describe, expect, it } from "vitest";
import { DEFAULT_PREVIEW_VIEW, staticMapUrl } from "@/components/map-preview";

describe("staticMapUrl", () => {
  it("asks for the live map's default view as a 640x640 JPEG at scale 1", () => {
    const url = new URL(staticMapUrl(DEFAULT_PREVIEW_VIEW, "light", "KEY", ""));
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/staticmap");
    expect(url.searchParams.get("center")).toBe("53.5,-114.5");
    expect(url.searchParams.get("zoom")).toBe("6");
    expect(url.searchParams.get("size")).toBe("640x640");
    expect(url.searchParams.get("scale")).toBe("1");
    expect(url.searchParams.get("format")).toBe("jpg");
    expect(url.searchParams.get("key")).toBe("KEY");
  });

  it("uses a real map ID for the light image, never the demo one", () => {
    const view = { lat: 51.0447, lng: -114.0719, zoom: 10 };
    expect(new URL(staticMapUrl(view, "light", "KEY", "abc123")).searchParams.get("map_id")).toBe("abc123");
    expect(new URL(staticMapUrl(view, "light", "KEY", "DEMO_MAP_ID")).searchParams.has("map_id")).toBe(false);
  });

  it("styles the dark image instead of using the map ID", () => {
    const url = new URL(staticMapUrl(DEFAULT_PREVIEW_VIEW, "dark", "KEY", "abc123"));
    expect(url.searchParams.has("map_id")).toBe(false);
    expect(url.searchParams.getAll("style").length).toBeGreaterThan(5);
  });
});
