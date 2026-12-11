import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MonitoredSources } from "@/components/monitored-sources";
import { enabledSources, enabledSourcesByPlatform, sourceBrowseUrl } from "@/lib/ingest/sources";

describe("MonitoredSources", () => {
  it("renders a collapsed native details disclosure listing every enabled social source", () => {
    const html = renderToStaticMarkup(<MonitoredSources />);
    const enabled = enabledSources();

    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html).toContain("<summary");
    expect(html).toContain(`Social sources we monitor`);
    expect(html).toContain(`(${enabled.length})`);

    for (const group of enabledSourcesByPlatform()) {
      expect(html).toContain(group.platformLabel);
    }

    for (const source of enabled) {
      const escapedHref = sourceBrowseUrl(source).replaceAll("&", "&amp;");
      expect(html).toContain(`href="${escapedHref}"`);
    }
  });

  it("omits disabled sources and opens all links safely in a new tab", () => {
    const html = renderToStaticMarkup(<MonitoredSources />);
    expect(html).not.toContain("Alberta D.O.T and Photo Radar Watch");
    expect(html).not.toContain("Bluesky");

    const anchors = html.match(/<a [^>]+>/g) ?? [];
    expect(anchors.length).toBe(enabledSources().length);
    for (const anchor of anchors) {
      expect(anchor).toContain('target="_blank"');
      expect(anchor).toContain('rel="noopener noreferrer"');
    }
  });

  it("renders nothing when given no enabled source groups", () => {
    expect(renderToStaticMarkup(<MonitoredSources groups={[]} />)).toBe("");
  });
});
