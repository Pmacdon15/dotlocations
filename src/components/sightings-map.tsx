"use client";

import {
  AdvancedMarker,
  APIProvider,
  ColorScheme,
  ControlPosition,
  Map as GoogleMap,
  InfoWindow,
  MapControl,
  useMap,
} from "@vis.gl/react-google-maps";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Sighting } from "@/dal/sightings";
import { ALBERTA_OUTLINE } from "@/lib/alberta-outline";
import {
  ALBERTA_BOUNDS,
  ALBERTA_CENTER,
  googleMapsUrl,
  isNorthUp,
  normalizeHeading,
  northArrowLabel,
  northArrowRotation,
} from "@/lib/geo";
import { formatAlbertaTime, type HeatPoint, timeBeforeSnapshot } from "@/lib/history";
import { notThereText, type SightingState, timeAgo } from "@/lib/lifecycle";
import type { ScaleStatus } from "@/lib/scale-status";
import { SCALE_KIND_LABELS, SCALES_SOURCE_URL, scaleTitle } from "@/lib/scales";
import { HeatmapOverlay } from "./heatmap-overlay";
import { MapErrorBoundary, WhenMapsLoads } from "./map-error-boundary";
import { MapPreview, type MapPreviewView } from "./map-preview";
import {
  isOpenAndStaffed,
  SCALE_STATUS_STYLES,
  ScaleIcon,
  ScaleStatusLine,
  ScaleUsualHours,
  type ScaleView,
} from "./scale-details";
import { SightingPhotos } from "./sighting-photos";
import type { Draft, FocusSpot, Moving, Selection } from "./sightings-explorer";

/** Markers added to the map per frame while it fills in. */
const MARKER_BATCH = 8;

/**
 * How many markers to show: none until `ready`, then MARKER_BATCH more each
 * frame until all are up, then every marker from then on. Each AdvancedMarker
 * builds DOM and a Google marker element, and mounting ~50 in one commit was
 * a 400 ms+ main-thread task on PageSpeed's emulated phone (most of the page's
 * Total Blocking Time). The preview image covers the map until its tiles have
 * drawn, so holding markers back until then hides nothing anyone can see.
 */
function useMarkerReveal(ready: boolean, total: number): number {
  const [count, setCount] = useState(0);
  // Carries progress across effect re-runs (e.g. the history slider changing `total` mid-reveal).
  const shownRef = useRef(0);
  const done = count === Number.POSITIVE_INFINITY;
  useEffect(() => {
    if (!ready || done) return;
    let id = 0;
    const step = () => {
      shownRef.current += MARKER_BATCH;
      const shown = shownRef.current;
      // Once all are up, stay "all": markers for sightings that arrive later show at once.
      if (shown >= total) {
        setCount(Number.POSITIVE_INFINITY);
        return;
      }
      setCount(shown);
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [ready, done, total]);
  return count;
}

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
/** Advanced markers need a Map ID. DEMO_MAP_ID works for development. */
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

export type AlertZone = { lat: number; lng: number; radiusKm: number };

type Props = {
  sightings: (Sighting & { state: SightingState })[];
  /** Fixed weigh scales with their status (on the History tab, as it was at the selected time). */
  scales?: ScaleView[];
  now: number;
  mode?: "live" | "history";
  /** When set, draws these weighted points as a heat map (History tab's heat map view). */
  heatPoints?: readonly HeatPoint[];
  draft?: Draft | null;
  /** Bumped whenever the map should fly to the draft (e.g. after locating the user). */
  focusKey?: number;
  /** A sighting picked from the list: the map flies to it and opens its popup. */
  selected: Selection | null;
  /** A focused location from "My location" or location search. */
  focusSpot: FocusSpot | null;
  /** Radius (km) of the "Nearby DOT spots" search, drawn as a circle around focusSpot. */
  nearbyRadiusKm?: number | null;
  /** Active push notification watch radius, rendered as a non-clickable circle overlay. */
  alertZone?: AlertZone | null;
  /** Whether the alert radius circle is drawn (the user can hide it). */
  showAlertArea?: boolean;
  onToggleAlertArea?: () => void;
  /** Set while a sighting's pin is being moved; the draft pin is then its new spot. */
  moving?: Moving | null;
  locatingUser: boolean;
  onLocateMe: () => void;
  onClearFocus: () => void;
  onPick?: (spot: Draft) => void;
  onClearDraft?: () => void;
  onConfirm?: (id: string) => void;
  onNotThere?: (id: string) => void;
  onAdjust?: (id: string) => void;
  onScaleReport?: (id: string, status: ScaleStatus) => void;
  pending?: boolean;
  /** The view the still preview shows until the map has drawn (defaults to all of Alberta). */
  previewView?: MapPreviewView;
};

const MAP_CLASS = "z-0 h-[60vh] min-h-80 w-full overflow-hidden rounded-lg";

function subscribeDark(cb: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function usePrefersDark() {
  return useSyncExternalStore(
    subscribeDark,
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    () => false,
  );
}

const ALBERTA_PATH = ALBERTA_OUTLINE.map(([lat, lng]) => ({ lat, lng }));

/**
 * Draws a subtle outline (with a very faint fill) around Alberta. It is not
 * clickable, so clicks fall through to the map and markers as before.
 */
function AlbertaOutline({ dark }: { dark: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const color = dark ? "#38bdf8" : "#2563eb"; // sky-400 on dark, blue-600 on light
    const polygon = new google.maps.Polygon({
      map,
      paths: ALBERTA_PATH,
      clickable: false,
      strokeColor: color,
      strokeOpacity: dark ? 0.7 : 0.6,
      strokeWeight: 2,
      fillColor: color,
      fillOpacity: 0.04,
      zIndex: 0,
    });
    return () => polygon.setMap(null);
  }, [map, dark]);
  return null;
}

/** Draws the user's push notification radius as a subtle non-clickable circle overlay. */
function AlertRadiusCircle({ zone, dark }: { zone: AlertZone; dark: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const color = dark ? "#f59e0b" : "#d97706"; // amber-500 / amber-600
    const circle = new google.maps.Circle({
      map,
      center: { lat: zone.lat, lng: zone.lng },
      radius: zone.radiusKm * 1000,
      clickable: false,
      strokeColor: color,
      strokeOpacity: 0.8,
      strokeWeight: 2,
      fillColor: color,
      fillOpacity: dark ? 0.1 : 0.08,
      zIndex: 1,
    });
    return () => circle.setMap(null);
  }, [map, zone.lat, zone.lng, zone.radiusKm, dark]);
  return null;
}

/** Google's live traffic layer (road colours). Not clickable, so markers and map clicks still work. */
function TrafficLayer() {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const layer = new google.maps.TrafficLayer();
    layer.setMap(map);
    return () => layer.setMap(null);
  }, [map]);
  return null;
}

/** A small on-map button to turn a layer (scales, alert area) on or off. */
function LayerToggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className="m-2.5 mr-0 rounded-sm bg-white px-3 py-1.5 text-sm font-medium text-slate-900 shadow-md hover:bg-slate-100"
    >
      {label}: {on ? "On" : "Off"}
    </button>
  );
}

/** Google-Maps-style on-map button that centers the map on the user's current location. */
function LocateMeControl({ locating, onClick }: { locating: boolean; onClick: () => void }) {
  return (
    <MapControl position={ControlPosition.RIGHT_BOTTOM}>
      <button
        type="button"
        disabled={locating}
        onClick={onClick}
        title="Focus on my location"
        aria-label="Focus on my location"
        className="m-2.5 flex h-10 w-10 items-center justify-center rounded-sm bg-white text-slate-800 shadow-md hover:bg-slate-100 disabled:opacity-60"
      >
        <CrosshairIcon className={`h-5 w-5 ${locating ? "animate-pulse text-blue-600" : ""}`} />
      </button>
    </MapControl>
  );
}

/** Subscribes to the live heading and tilt of the Google Map instance. */
function useMapOrientation(map: google.maps.Map | null) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!map) return () => {};
      const headingListener = map.addListener("heading_changed", onStoreChange);
      const tiltListener = map.addListener("tilt_changed", onStoreChange);
      return () => {
        headingListener.remove();
        tiltListener.remove();
      };
    },
    [map],
  );
  const heading = useSyncExternalStore(
    subscribe,
    () => normalizeHeading(map?.getHeading()),
    () => 0,
  );
  const tilt = useSyncExternalStore(
    subscribe,
    () => map?.getTilt() ?? 0,
    () => 0,
  );
  return { heading, tilt };
}

/**
 * On-map north arrow / compass control that orients the map, rotates live as
 * the map heading changes, and resets to north-up (heading 0, tilt 0) on click.
 */
function NorthArrowControl() {
  const map = useMap();
  const { heading, tilt } = useMapOrientation(map);
  const northUp = isNorthUp(heading, tilt);
  const label = northArrowLabel(heading, tilt);

  function resetNorth() {
    if (!map) return;
    if (typeof map.moveCamera === "function") {
      map.moveCamera({ heading: 0, tilt: 0 });
    } else {
      map.setHeading(0);
      map.setTilt(0);
    }
  }

  return (
    <MapControl position={ControlPosition.INLINE_END_BLOCK_START}>
      <button
        type="button"
        onClick={resetNorth}
        title={label}
        aria-label={label}
        className={`m-2.5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-sm bg-white text-slate-900 shadow-md hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          northUp ? "" : "ring-2 ring-red-600/80"
        }`}
      >
        <NorthArrowIcon rotation={northArrowRotation(heading)} className="h-8 w-8" />
      </button>
    </MapControl>
  );
}

/** Pans and zooms to the draft pin whenever focusKey changes. */
function FlyToDraft({ draft, focusKey }: { draft: Draft | null; focusKey: number }) {
  const map = useMap();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only fly on a new focus request, not on every drag of the pin
  useEffect(() => {
    if (!map || !draft || focusKey === 0) return;
    map.panTo(draft);
    if ((map.getZoom() ?? 0) < 14) map.setZoom(14);
    // Only react to explicit focus requests, not to every drag of the pin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusKey]);
  return null;
}

/** Pans and zooms to a sighting whenever one is picked from the list. */
function FlyToSelected({ target }: { target: { lat: number; lng: number; key: number } | null }) {
  const map = useMap();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only fly on a new pick, not when the sightings list refreshes
  useEffect(() => {
    if (!map || !target) return;
    map.panTo(target);
    if ((map.getZoom() ?? 0) < 13) map.setZoom(13);
    // Only fly on a new pick, not when the sightings list refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, target?.key]);
  return null;
}

/**
 * Draws the "Nearby DOT spots" search radius as a circle around the focused
 * location. It is not clickable, so map clicks still work inside it. When the
 * radius changes for the same spot, the map zooms to fit the new circle.
 */
function NearbyRadius({ focusSpot, radiusKm, dark }: { focusSpot: FocusSpot; radiusKm: number; dark: boolean }) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);
  const lastRef = useRef<{ key: number; radiusKm: number } | null>(null);
  const { lat, lng, key } = focusSpot;

  useEffect(() => {
    if (!map) return;
    const circle = new google.maps.Circle({ map, clickable: false, zIndex: 1 });
    circleRef.current = circle;
    return () => {
      circle.setMap(null);
      circleRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const circle = circleRef.current;
    if (!map || !circle) return;
    const color = dark ? "#f87171" : "#dc2626"; // red-400 on dark, red-600 on light
    circle.setOptions({
      center: { lat, lng },
      radius: radiusKm * 1000,
      strokeColor: color,
      strokeOpacity: 0.8,
      strokeWeight: 2,
      fillColor: color,
      fillOpacity: 0.06,
    });
    const last = lastRef.current;
    lastRef.current = { key, radiusKm };
    // Only refit when the user picks a new radius; a new focus spot uses FlyToFocus's zoom.
    if (last && last.key === key && last.radiusKm !== radiusKm) {
      const bounds = circle.getBounds();
      if (bounds) map.fitBounds(bounds, 24);
    }
  }, [map, lat, lng, key, radiusKm, dark]);

  return null;
}

/** Pans and zooms to the focused user or searched location whenever focusSpot.key changes. */
function FlyToFocus({ focusSpot }: { focusSpot: FocusSpot | null }) {
  const map = useMap();
  // biome-ignore lint/correctness/useExhaustiveDependencies: only fly on a new focus request, not on re-renders
  useEffect(() => {
    if (!map || !focusSpot) return;
    map.panTo({ lat: focusSpot.lat, lng: focusSpot.lng });
    map.setZoom(focusSpot.zoom);
    // Only react to a new focus request, not re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusSpot?.key]);
  return null;
}

export default function SightingsMap({
  sightings,
  scales = [],
  now,
  mode = "live",
  heatPoints,
  draft = null,
  focusKey = 0,
  selected,
  focusSpot,
  nearbyRadiusKm = null,
  alertZone = null,
  showAlertArea = true,
  onToggleAlertArea,
  moving = null,
  locatingUser,
  onLocateMe,
  onClearFocus,
  onPick,
  onClearDraft,
  onConfirm,
  onNotThere,
  onAdjust,
  onScaleReport,
  pending = false,
  previewView,
}: Props) {
  const isHistory = mode === "history";
  // The still preview covers the map until its first tiles have drawn.
  const [tilesLoaded, setTilesLoaded] = useState(false);
  const markerCount = useMarkerReveal(tilesLoaded, sightings.length + scales.length);
  const dark = usePrefersDark();
  // Google fires dragstart/dragend even for a plain tap on a draggable marker, so only a
  // drag that actually moved the pin counts as a drag; a tap still removes the pin.
  const draggingDraftRef = useRef(false);
  const lastDraftDragEndRef = useRef(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [focusPopupOpen, setFocusPopupOpen] = useState(false);
  const [showScales, setShowScales] = useState(true);
  // While a spot's "Nearby" circle is up, the alert circle would only clutter it, so it steps aside.
  const nearbyCircleShown = Boolean(focusSpot && nearbyRadiusKm);
  // Open the picked sighting's popup (adjusting state during render, not in an effect).
  const [seenKey, setSeenKey] = useState<number | null>(null);
  if (selected && selected.key !== seenKey) {
    setSeenKey(selected.key);
    setOpenId(selected.id);
    setFocusPopupOpen(false);
    if (scales.some((sc) => sc.id === selected.id)) setShowScales(true);
  }
  const [seenFocusKey, setSeenFocusKey] = useState<number | null>(null);
  if (focusSpot && focusSpot.key !== seenFocusKey) {
    setSeenFocusKey(focusSpot.key);
    setOpenId(null);
    setFocusPopupOpen(false);
  }
  const picked = selected
    ? (sightings.find((s) => s.id === selected.id) ?? scales.find((sc) => sc.id === selected.id))
    : undefined;
  const flyTarget = picked && selected ? { lat: picked.lat, lng: picked.lng, key: selected.key } : null;
  const open = sightings.find((s) => s.id === openId) ?? null;
  const openScale = showScales ? (scales.find((sc) => sc.id === openId) ?? null) : null;

  if (!API_KEY) {
    return (
      <div
        className={`${MAP_CLASS} flex items-center justify-center bg-slate-200 p-6 text-center text-sm dark:bg-slate-800`}
      >
        {isHistory
          ? "The map isn't configured yet (missing NEXT_PUBLIC_GOOGLE_MAPS_API_KEY). You can still browse historical sightings below."
          : "The map isn't configured yet (missing NEXT_PUBLIC_GOOGLE_MAPS_API_KEY). You can still report at your location below."}
      </div>
    );
  }

  return (
    <APIProvider apiKey={API_KEY}>
      <MapErrorBoundary className={MAP_CLASS}>
        <WhenMapsLoads className={MAP_CLASS}>
          <div className="relative">
            {tilesLoaded ? null : <MapPreview view={previewView} overlay />}
            <GoogleMap
              className={MAP_CLASS}
              onTilesLoaded={() => setTilesLoaded(true)}
              mapId={MAP_ID}
              internalUsageAttributionIds={["gmp_git_agentskills_v1"]}
              defaultCenter={{ lat: ALBERTA_CENTER[0], lng: ALBERTA_CENTER[1] }}
              defaultZoom={6}
              gestureHandling="greedy"
              clickableIcons={false}
              streetViewControl={false}
              mapTypeControl={false}
              rotateControl={false}
              colorScheme={dark ? ColorScheme.DARK : ColorScheme.LIGHT}
              restriction={{
                latLngBounds: {
                  south: ALBERTA_BOUNDS.south - 2,
                  north: ALBERTA_BOUNDS.north + 2,
                  west: ALBERTA_BOUNDS.west - 4,
                  east: ALBERTA_BOUNDS.east + 4,
                },
              }}
              onClick={(e) => {
                const ll = e.detail.latLng;
                if (!ll) return;
                setOpenId(null);
                setFocusPopupOpen(false);
                if (!isHistory && onPick) onPick({ lat: ll.lat, lng: ll.lng });
              }}
            >
              <AlbertaOutline dark={dark} />
              {heatPoints ? <HeatmapOverlay points={heatPoints} /> : null}
              {!isHistory && alertZone && showAlertArea && !nearbyCircleShown ? (
                <AlertRadiusCircle zone={alertZone} dark={dark} />
              ) : null}
              {!isHistory ? <TrafficLayer /> : null}
              {scales.length > 0 || (!isHistory && alertZone && onToggleAlertArea) ? (
                <MapControl position={ControlPosition.TOP_LEFT}>
                  <div className="flex flex-wrap">
                    {scales.length ? (
                      <LayerToggle label="Scales" on={showScales} onToggle={() => setShowScales((v) => !v)} />
                    ) : null}
                    {!isHistory && alertZone && onToggleAlertArea ? (
                      <LayerToggle label="Alert area" on={showAlertArea} onToggle={onToggleAlertArea} />
                    ) : null}
                  </div>
                </MapControl>
              ) : null}
              <NorthArrowControl />
              <LocateMeControl locating={locatingUser} onClick={onLocateMe} />
              <FlyToDraft draft={draft} focusKey={focusKey} />
              <FlyToSelected target={flyTarget} />
              <FlyToFocus focusSpot={focusSpot} />
              {focusSpot && nearbyRadiusKm ? (
                <NearbyRadius focusSpot={focusSpot} radiusKm={nearbyRadiusKm} dark={dark} />
              ) : null}

              {sightings.slice(0, markerCount).map((s) => {
                const active = s.state === "active";
                // While its pin is being moved, the old spot stays faintly visible for reference.
                const beingMoved = moving?.id === s.id;
                return (
                  <AdvancedMarker
                    key={s.id}
                    position={{ lat: s.lat, lng: s.lng }}
                    zIndex={active ? 2 : 1}
                    title={s.label || s.road || "Reported location"}
                    anchorLeft="-50%"
                    anchorTop="-50%"
                    onClick={() => {
                      setFocusPopupOpen(false);
                      setOpenId(s.id);
                    }}
                  >
                    <span
                      className={`block rounded-full border-2 ${beingMoved ? "opacity-40" : ""} ${
                        active
                          ? "h-5 w-5 border-red-800 bg-red-600/85"
                          : "h-4.5 w-4.5 border-dashed border-slate-900 bg-slate-600/90 shadow-md ring-2 ring-white/90 dark:border-slate-100 dark:bg-slate-400/90 dark:ring-slate-950/90"
                      }`}
                    />
                  </AdvancedMarker>
                );
              })}

              {showScales
                ? scales.slice(0, Math.max(0, markerCount - sightings.length)).map((sc) => (
                    <AdvancedMarker
                      className={moving?.id === sc.id ? "opacity-40" : undefined}
                      key={sc.id}
                      position={{ lat: sc.lat, lng: sc.lng }}
                      zIndex={sc.status === "open" ? 4 : 3}
                      title={`${scaleTitle(sc)}: ${SCALE_STATUS_STYLES[sc.status].label}`}
                      anchorLeft="-50%"
                      anchorTop="-50%"
                      onClick={() => {
                        setFocusPopupOpen(false);
                        setOpenId(sc.id);
                      }}
                    >
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-md border-2 shadow-md ${
                          isOpenAndStaffed(sc)
                            ? "border-red-600 bg-emerald-500 text-white ring-2 ring-red-600"
                            : sc.status === "open"
                              ? "border-emerald-900 bg-emerald-500 text-white"
                              : sc.status === "closed"
                                ? "border-slate-950 bg-slate-700 text-white"
                                : "border-slate-600 bg-white text-slate-700"
                        }`}
                      >
                        <ScaleIcon className="h-5 w-5" />
                      </span>
                    </AdvancedMarker>
                  ))
                : null}

              {openScale ? (
                <InfoWindow
                  position={{ lat: openScale.lat, lng: openScale.lng }}
                  pixelOffset={[0, -16]}
                  onCloseClick={() => setOpenId(null)}
                  headerContent={<p className="font-semibold text-slate-900">{scaleTitle(openScale)}</p>}
                >
                  <div className="space-y-1.5 text-sm text-slate-900">
                    <p className="text-xs text-slate-600">
                      {SCALE_KIND_LABELS[openScale.kind]} · {openScale.name}
                    </p>
                    <p>
                      <ScaleStatusLine scale={openScale} now={now} historical={isHistory} />
                    </p>
                    <ScaleUsualHours scale={openScale} now={now} />
                    {onScaleReport ? (
                      <p className="flex flex-wrap gap-3 pt-1">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => onScaleReport(openScale.id, "open")}
                          className="underline disabled:opacity-50"
                        >
                          It&apos;s open
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => onScaleReport(openScale.id, "closed")}
                          className="underline disabled:opacity-50"
                        >
                          It&apos;s closed
                        </button>
                      </p>
                    ) : null}
                    <p className="flex flex-wrap gap-3">
                      <a
                        className="text-blue-700 underline"
                        href={googleMapsUrl(openScale.lat, openScale.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open in Google Maps
                      </a>
                      <a
                        className="text-blue-700 underline"
                        href={SCALES_SOURCE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Official station list
                      </a>
                    </p>
                    {onAdjust ? (
                      <p>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenId(null);
                            onAdjust(openScale.id);
                          }}
                          className="text-xs text-slate-600 underline"
                        >
                          Wrong spot? Adjust location
                        </button>
                        {openScale.adjusted ? (
                          <span className="text-xs text-slate-500"> · adjusted by visitors</span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                </InfoWindow>
              ) : null}

              {open ? (
                <InfoWindow
                  position={{ lat: open.lat, lng: open.lng }}
                  pixelOffset={[0, -10]}
                  onCloseClick={() => setOpenId(null)}
                  headerContent={
                    <p className="font-semibold text-slate-900">
                      {open.label || open.road || "Reported location"}
                      {open.direction ? ` · ${open.direction}` : ""}
                    </p>
                  }
                >
                  <div className="space-y-1 text-sm text-slate-900">
                    <p>
                      {open.state === "active" ? "Confirmed " : "Unconfirmed — last seen "}
                      {isHistory
                        ? `${timeBeforeSnapshot(open.lastConfirmedAt, now)} (${formatAlbertaTime(new Date(open.lastConfirmedAt).getTime())})`
                        : timeAgo(open.lastConfirmedAt, now)}
                    </p>
                    <p>
                      {open.confirmationCount} report{open.confirmationCount === 1 ? "" : "s"}
                      {open.lowConfidence ? " · location approximate" : ""}
                      {open.notThereVotes ? ` · ${notThereText(open.notThereVotes)}` : ""}
                    </p>
                    <SightingPhotos images={open.images} size="sm" className="pt-1" />
                    <p className="flex flex-wrap gap-3 pt-1">
                      <a
                        className="text-blue-700 underline"
                        href={googleMapsUrl(open.lat, open.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open in Google Maps
                      </a>
                      {open.sourceLink ? (
                        <a
                          className="text-blue-700 underline"
                          href={open.sourceLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {open.sourceLink.kind === "post"
                            ? `${open.sourceLink.platformLabel} post`
                            : open.sourceLink.platform === "reddit"
                              ? "Reddit"
                              : `${open.sourceLink.platformLabel} group`}
                        </a>
                      ) : null}
                      {!isHistory && onConfirm ? (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => onConfirm(open.id)}
                          className="underline disabled:opacity-50"
                        >
                          Still there
                        </button>
                      ) : null}
                      {!isHistory && onNotThere ? (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => onNotThere(open.id)}
                          className="underline disabled:opacity-50"
                        >
                          Not there
                        </button>
                      ) : null}
                    </p>
                    {!isHistory && onAdjust ? (
                      <p>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenId(null);
                            onAdjust(open.id);
                          }}
                          className="text-xs text-slate-600 underline"
                        >
                          Wrong spot? Adjust location
                        </button>
                      </p>
                    ) : null}
                  </div>
                </InfoWindow>
              ) : null}

              {focusSpot ? (
                <AdvancedMarker
                  position={{ lat: focusSpot.lat, lng: focusSpot.lng }}
                  zIndex={500}
                  title={focusSpot.label}
                  anchorLeft={focusSpot.kind === "user" ? "-50%" : undefined}
                  anchorTop={focusSpot.kind === "user" ? "-50%" : undefined}
                  onClick={() => {
                    setOpenId(null);
                    setFocusPopupOpen(true);
                  }}
                >
                  {focusSpot.kind === "user" ? <UserLocationDot /> : <SearchPin />}
                </AdvancedMarker>
              ) : null}

              {focusSpot && focusPopupOpen ? (
                <InfoWindow
                  position={{ lat: focusSpot.lat, lng: focusSpot.lng }}
                  pixelOffset={focusSpot.kind === "user" ? [0, -12] : [0, -34]}
                  onCloseClick={() => setFocusPopupOpen(false)}
                  headerContent={<p className="font-semibold text-slate-900">{focusSpot.label}</p>}
                >
                  <div className="space-y-1.5 text-sm text-slate-900">
                    <p className="flex gap-3">
                      {!isHistory && onPick ? (
                        <button
                          type="button"
                          onClick={() => {
                            setFocusPopupOpen(false);
                            onPick({ lat: focusSpot.lat, lng: focusSpot.lng });
                          }}
                          className="text-blue-700 underline"
                        >
                          Report a sighting here
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setFocusPopupOpen(false);
                          onClearFocus();
                        }}
                        className="text-slate-600 underline"
                      >
                        Clear
                      </button>
                    </p>
                  </div>
                </InfoWindow>
              ) : null}

              {!isHistory && draft && onPick ? (
                <AdvancedMarker
                  position={draft}
                  draggable
                  zIndex={1000}
                  title={
                    moving
                      ? onClearDraft
                        ? "New location — drag to adjust, or click to cancel"
                        : "New location — drag to adjust"
                      : onClearDraft
                        ? "Your report — drag to adjust, or click to remove"
                        : "Your report — drag to adjust"
                  }
                  onClick={
                    onClearDraft
                      ? () => {
                          if (draggingDraftRef.current || Date.now() - lastDraftDragEndRef.current < 150) return;
                          onClearDraft();
                        }
                      : undefined
                  }
                  onDragStart={() => {
                    draggingDraftRef.current = true;
                  }}
                  onDragEnd={(e) => {
                    draggingDraftRef.current = false;
                    lastDraftDragEndRef.current = Date.now();
                    const ll = e.latLng;
                    if (!ll) return;
                    const moved = Math.abs(ll.lat() - draft.lat) > 1e-7 || Math.abs(ll.lng() - draft.lng) > 1e-7;
                    if (moved) onPick({ lat: ll.lat(), lng: ll.lng() });
                    else onClearDraft?.(); // A tap, not a drag: remove the pin.
                  }}
                >
                  <DraftPin />
                </AdvancedMarker>
              ) : null}
            </GoogleMap>
          </div>
        </WhenMapsLoads>
      </MapErrorBoundary>
    </APIProvider>
  );
}

/** Google-Maps-style pulsing blue dot for the user's current location. */
function UserLocationDot() {
  return (
    <span className="relative flex h-5 w-5 items-center justify-center">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-60" />
      <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow-md" />
    </span>
  );
}

/** A compact emerald teardrop pin for a searched location (distinct from the blue report pin). */
function SearchPin() {
  return (
    <svg width="28" height="38" viewBox="0 0 36 48" aria-hidden className="drop-shadow-md">
      <path
        d="M18 47C18 47 34 29.5 34 18A16 16 0 0 0 2 18C2 29.5 18 47 18 47Z"
        fill="#0d9488"
        stroke="#115e59"
        strokeWidth="2"
      />
      <circle cx="18" cy="18" r="5.5" fill="white" />
    </svg>
  );
}

/** A blue teardrop pin; its tip is the reported spot (default bottom-center anchor). */
function DraftPin() {
  return (
    <svg
      width="36"
      height="48"
      viewBox="0 0 36 48"
      aria-hidden
      className="cursor-pointer drop-shadow-md active:cursor-grabbing"
    >
      <path
        d="M18 47C18 47 34 29.5 34 18A16 16 0 0 0 2 18C2 29.5 18 47 18 47Z"
        fill="#2563eb"
        stroke="#1e3a8a"
        strokeWidth="2"
      />
      <circle cx="18" cy="18" r="6" fill="white" />
    </svg>
  );
}

function CrosshairIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="7" />
      <path strokeLinecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
    </svg>
  );
}

function NorthArrowIcon({ rotation, className }: { rotation: number; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" className={className}>
      <g transform={`rotate(${rotation} 18 18)`}>
        <path
          d="M15.5 10.5V4.5L20.5 10.5V4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M18 12.8L22.2 22.15H13.8Z" fill="#dc2626" />
        <path d="M18 31.5L22.2 22.15H13.8Z" fill="#64748b" />
        <circle cx="18" cy="22.15" r="1.35" fill="#ffffff" />
      </g>
    </svg>
  );
}
