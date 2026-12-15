import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const maps = vi.hoisted(() => ({ status: "LOADED", map: null as unknown }));

vi.mock("@vis.gl/react-google-maps", () => ({
  APILoadingStatus: {
    NOT_LOADED: "NOT_LOADED",
    LOADING: "LOADING",
    LOADED: "LOADED",
    FAILED: "FAILED",
    AUTH_FAILURE: "AUTH_FAILURE",
  },
  useApiLoadingStatus: () => maps.status,
  useMap: () => maps.map,
}));

// Run effects synchronously during render and keep their cleanups, so the overlay's
// lifecycle (mount, Google calling draw, unmount) can be driven without a DOM.
const effects = vi.hoisted(() => ({ cleanups: [] as (() => void)[] }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useEffect: (fn: () => undefined | (() => void)) => {
      const cleanup = fn();
      if (cleanup) effects.cleanups.push(cleanup);
    },
  };
});

import { HeatmapOverlay } from "@/components/heatmap-overlay";
import { MapErrorBoundary, MapUnavailable, WhenMapsLoads } from "@/components/map-error-boundary";
import type { HeatPoint } from "@/lib/history";

describe("WhenMapsLoads", () => {
  afterEach(() => {
    maps.status = "LOADED";
  });

  it.each(["FAILED", "AUTH_FAILURE"])("shows the fallback instead of the map when the API is %s", (status) => {
    maps.status = status;
    const html = renderToStaticMarkup(
      <WhenMapsLoads className="h-96">
        <div>the map</div>
      </WhenMapsLoads>,
    );
    expect(html).toContain("Map unavailable, try reloading.");
    expect(html).not.toContain("the map");
  });

  it.each(["NOT_LOADED", "LOADING", "LOADED"])("renders the map while the API is %s", (status) => {
    maps.status = status;
    const html = renderToStaticMarkup(
      <WhenMapsLoads className="h-96">
        <div>the map</div>
      </WhenMapsLoads>,
    );
    expect(html).toContain("the map");
    expect(html).not.toContain("Map unavailable");
  });
});

describe("MapErrorBoundary", () => {
  it("switches to the fallback when the map throws while rendering", () => {
    expect(MapErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
    const boundary = new MapErrorBoundary({ className: "h-96", children: <div>the map</div> });
    expect(renderToStaticMarkup(boundary.render())).toContain("the map");
    boundary.state = { failed: true };
    const html = renderToStaticMarkup(boundary.render());
    expect(html).toContain("Map unavailable, try reloading.");
    expect(html).toContain("Reload");
  });

  it("still reports the caught error", () => {
    const reportError = vi.fn();
    vi.stubGlobal("window", { reportError });
    const error = new Error("boom");
    new MapErrorBoundary({ className: "", children: null }).componentDidCatch(error);
    expect(reportError).toHaveBeenCalledWith(error);
    vi.unstubAllGlobals();
  });

  it("keeps the map's size classes on the fallback", () => {
    expect(renderToStaticMarkup(<MapUnavailable className="h-[60vh] w-full" />)).toContain("h-[60vh] w-full");
  });
});

describe("HeatmapOverlay", () => {
  const ctx = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn(),
  };
  const fakeCanvas = () => ({
    width: 0,
    height: 0,
    style: {} as Record<string, string>,
    getContext: () => ctx,
    remove: vi.fn(),
  });
  let overlays: { draw(): void; setMap(m: unknown): void; getProjection: () => unknown }[];
  let projection: unknown;

  beforeEach(() => {
    overlays = [];
    effects.cleanups = [];
    projection = { fromLatLngToDivPixel: () => ({ x: 50, y: 50 }) };
    vi.stubGlobal("document", { createElement: fakeCanvas });
    class OverlayView {
      constructor() {
        overlays.push(this as never);
      }
      setMap() {}
      getPanes() {
        return { overlayLayer: { appendChild: vi.fn() } };
      }
      getProjection() {
        return projection;
      }
    }
    vi.stubGlobal("google", { maps: { OverlayView, LatLng: class {} } });
    maps.map = {
      getCenter: () => ({}),
      getDiv: () => ({ clientWidth: 100, clientHeight: 100 }),
      getZoom: () => 6,
      addListener: () => ({ remove: vi.fn() }),
    };
    ctx.drawImage.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    maps.map = null;
  });

  const points: HeatPoint[] = [
    {
      id: "a",
      lat: 51,
      lng: -114,
      weight: 3,
      label: null,
      road: null,
      direction: null,
      lastReportedAt: "2026-12-14T00:00:00Z",
    },
  ];

  it("draws while mounted and ignores draw() calls Google makes after unmount", () => {
    renderToStaticMarkup(<HeatmapOverlay points={points} />);
    const [overlay] = overlays;
    overlay.draw();
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);

    for (const cleanup of effects.cleanups) cleanup();
    ctx.drawImage.mockClear();
    overlay.draw();
    expect(ctx.drawImage).not.toHaveBeenCalled();
  });

  it("doesn't throw out of Google's render frame when drawing fails", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    renderToStaticMarkup(<HeatmapOverlay points={points} />);
    projection = {
      fromLatLngToDivPixel: () => {
        throw new TypeError("Cannot read properties of undefined (reading 'getRootNode')");
      },
    };
    expect(() => overlays[0].draw()).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("does nothing before the map is ready or when the Maps library is missing", () => {
    maps.map = null;
    renderToStaticMarkup(<HeatmapOverlay points={points} />);
    expect(overlays).toHaveLength(0);

    maps.map = { addListener: vi.fn() };
    vi.stubGlobal("google", undefined);
    expect(() => renderToStaticMarkup(<HeatmapOverlay points={points} />)).not.toThrow();
    expect(overlays).toHaveLength(0);
  });
});
