import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Draft, Moving } from "@/components/sightings-explorer";

type CapturedMapProps = {
  onClick?: (e: { detail: { latLng: Draft | null } }) => void;
  children?: ReactNode;
};

type CapturedMarkerProps = {
  position?: Draft;
  draggable?: boolean;
  zIndex?: number;
  title?: string;
  onClick?: () => void;
  onDragStart?: () => void;
  onDragEnd?: (e: { latLng: { lat: () => number; lng: () => number } | null }) => void;
  children?: ReactNode;
};

const captured = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = "test-google-maps-key";
  return {
    mapProps: null as CapturedMapProps | null,
    markers: [] as CapturedMarkerProps[],
  };
});

vi.mock("@vis.gl/react-google-maps", () => ({
  APIProvider: ({ children }: { children?: ReactNode }) => <div data-testid="api-provider">{children}</div>,
  Map: (props: CapturedMapProps) => {
    captured.mapProps = props;
    return <div data-testid="google-map">{props.children}</div>;
  },
  AdvancedMarker: (props: CapturedMarkerProps) => {
    captured.markers.push(props);
    return <div data-marker-title={props.title}>{props.children}</div>;
  },
  InfoWindow: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MapControl: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  useMap: () => null,
  useApiLoadingStatus: () => "LOADED",
  APILoadingStatus: { LOADED: "LOADED", FAILED: "FAILED", AUTH_FAILURE: "AUTH_FAILURE" },
  ColorScheme: { DARK: "DARK", LIGHT: "LIGHT" },
  ControlPosition: {
    TOP_LEFT: "TOP_LEFT",
    RIGHT_BOTTOM: "RIGHT_BOTTOM",
    INLINE_END_BLOCK_START: "INLINE_END_BLOCK_START",
  },
}));

import SightingsMap from "@/components/sightings-map";

const NOW = Date.parse("2026-12-10T18:00:00Z");
const SPOT: Draft = { lat: 51.0447, lng: -114.0719 };

function renderMap(overrides: Partial<Parameters<typeof SightingsMap>[0]> = {}) {
  captured.mapProps = null;
  captured.markers = [];
  return renderToStaticMarkup(
    <SightingsMap
      sightings={[]}
      now={NOW}
      selected={null}
      focusSpot={null}
      locatingUser={false}
      onLocateMe={() => {}}
      onClearFocus={() => {}}
      {...overrides}
    />,
  );
}

describe("SightingsMap draft pin", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks a spot on map click and clears the draft pin when the pin itself is clicked", () => {
    const onPick = vi.fn();
    const onClearDraft = vi.fn();

    renderMap({ draft: SPOT, onPick, onClearDraft });

    expect(captured.mapProps?.onClick).toBeTypeOf("function");
    captured.mapProps?.onClick?.({ detail: { latLng: { lat: 53.5461, lng: -113.4938 } } });
    expect(onPick).toHaveBeenCalledWith({ lat: 53.5461, lng: -113.4938 });

    const draftMarker = captured.markers.find((m) => m.zIndex === 1000);
    expect(draftMarker).toBeDefined();
    expect(draftMarker?.position).toEqual(SPOT);
    expect(draftMarker?.draggable).toBe(true);
    expect(draftMarker?.title).toBe("Your report — drag to adjust, or click to remove");
    expect(draftMarker?.onClick).toBeTypeOf("function");

    onPick.mockClear();
    draftMarker?.onClick?.();
    expect(onClearDraft).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("updates the draft spot on drag without clearing it, then still clears on a subsequent click", () => {
    const onPick = vi.fn();
    const onClearDraft = vi.fn();

    renderMap({ draft: SPOT, onPick, onClearDraft });

    const draftMarker = captured.markers.find((m) => m.zIndex === 1000);
    expect(draftMarker).toBeDefined();

    // While dragging or immediately on drag release, stray clicks must not wipe out the pin.
    draftMarker?.onDragStart?.();
    draftMarker?.onClick?.();
    expect(onClearDraft).not.toHaveBeenCalled();

    draftMarker?.onDragEnd?.({
      latLng: { lat: () => 51.05, lng: () => -114.08 },
    });
    expect(onPick).toHaveBeenCalledWith({ lat: 51.05, lng: -114.08 });

    draftMarker?.onClick?.();
    expect(onClearDraft).not.toHaveBeenCalled();

    // Clicking the pin intentionally afterwards removes it.
    vi.advanceTimersByTime(200);
    draftMarker?.onClick?.();
    expect(onClearDraft).toHaveBeenCalledTimes(1);
  });

  it("treats a tap that fires dragstart/dragend without moving the pin as a remove", () => {
    const onPick = vi.fn();
    const onClearDraft = vi.fn();

    renderMap({ draft: SPOT, onPick, onClearDraft });

    const draftMarker = captured.markers.find((m) => m.zIndex === 1000);
    // Google Maps fires drag events even for a plain tap on a draggable marker.
    draftMarker?.onDragStart?.();
    draftMarker?.onDragEnd?.({ latLng: { lat: () => SPOT.lat, lng: () => SPOT.lng } });
    draftMarker?.onClick?.();

    expect(onPick).not.toHaveBeenCalled();
    expect(onClearDraft).toHaveBeenCalledTimes(1);
  });

  it("uses cancel wording on the draft pin while adjusting an existing sighting or scale", () => {
    const moving: Moving = {
      id: "sighting-1",
      name: "Hwy 2 · SB",
      from: SPOT,
      kind: "sighting",
    };
    const onClearDraft = vi.fn();

    renderMap({ draft: SPOT, moving, onPick: vi.fn(), onClearDraft });

    const draftMarker = captured.markers.find((m) => m.zIndex === 1000);
    expect(draftMarker?.title).toBe("New location — drag to adjust, or click to cancel");
    draftMarker?.onClick?.();
    expect(onClearDraft).toHaveBeenCalledTimes(1);
  });

  it("omits the draft pin when there is no draft or in history mode", () => {
    renderMap({ draft: null, onPick: vi.fn(), onClearDraft: vi.fn() });
    expect(captured.markers.find((m) => m.zIndex === 1000)).toBeUndefined();

    renderMap({ mode: "history", draft: SPOT, onPick: vi.fn(), onClearDraft: vi.fn() });
    expect(captured.markers.find((m) => m.zIndex === 1000)).toBeUndefined();
  });
});
