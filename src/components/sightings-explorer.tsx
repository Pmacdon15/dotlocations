"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { createContext, use, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { type ActionResult, confirmStillThere, reportNotThere, reportScaleStatus, reportSighting } from "@/app/actions";
import { adjustScaleLocation, adjustSightingLocation } from "@/app/move-actions";
import type { Sighting } from "@/dal/sightings";
import type { Fallible } from "@/lib/fallback";
import { DIRECTIONS, type Direction, distanceMeters, googleMapsUrl, isInAlberta } from "@/lib/geo";
import { notThereText, sightingState, timeAgo } from "@/lib/lifecycle";
import type { LocationSuggestion } from "@/lib/location-search";
import { MOVE_RULES, SCALE_MAX_FROM_OFFICIAL_M } from "@/lib/move-rules";
import {
  compassDirection,
  DEFAULT_NEARBY_RADIUS_KM,
  formatDistance,
  NEARBY_RADII_KM,
  type NearbyRadiusKm,
  summarizeNearby,
} from "@/lib/nearby";
import { foldSightingsIntoScales } from "@/lib/scale-sightings";
import type { ScaleReportSummary } from "@/lib/scale-status";
import { scaleTitle } from "@/lib/scales";
import { LocationSearch, type VisibleSighting } from "./location-search";
import { MapPreview, type MapPreviewView } from "./map-preview";
import { MonitoredSources } from "./monitored-sources";
import { type AlertPresetRequest, PushAlertsControl } from "./push-alerts-dialog";
import { buildScaleViews, type ScaleView } from "./scale-details";
import { ScalesPanel } from "./scales-panel";
import { SightingPhotos } from "./sighting-photos";
import type { AlertZone } from "./sightings-map";
import { useNow } from "./use-now";
import { useShowAlertArea } from "./use-show-alert-area";

/** The view the map opens at, so its still preview shows the same spot while the map's code loads. */
const PreviewViewContext = createContext<MapPreviewView | undefined>(undefined);

function LoadingMapPreview() {
  return <MapPreview view={use(PreviewViewContext)} />;
}

const SightingsMap = dynamic(() => import("./sightings-map"), {
  ssr: false,
  loading: LoadingMapPreview,
});

const subscribeNoop = () => () => {};
function readDeepLinkId(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get("sighting") ?? params.get("scale");
}

export type Draft = { lat: number; lng: number };
/** A sighting picked from the list; `key` changes on every pick so re-picking the same one still flies to it. */
export type Selection = { id: string; key: number };
/** A sighting whose pin is being moved with "Adjust location"; the blue draft pin is its new spot. */
export type Moving = { id: string; name: string; from: Draft; kind: "sighting" | "scale" };
/** A user-located or searched spot; `key` changes on each focus so re-picking re-centers the map. */
export type FocusSpot = {
  lat: number;
  lng: number;
  label: string;
  kind: "user" | "search";
  zoom: number;
  key: number;
};

export function SightingsExplorer({
  sightings: sightingsPromise,
  scaleReports: scaleReportsPromise,
  initialFocus,
}: {
  sightings: Promise<Fallible<Sighting[]>>;
  scaleReports: Promise<Fallible<ScaleReportSummary[]>>;
  initialFocus?: Omit<FocusSpot, "key">;
}) {
  const { data: all, failed: loadFailed } = use(sightingsPromise);
  const { data: scaleReports } = use(scaleReportsPromise);
  const now = useNow();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [focusSpot, setFocusSpot] = useState<FocusSpot | null>(() =>
    initialFocus ? { ...initialFocus, key: 1 } : null,
  );
  const previewView = useMemo<MapPreviewView | undefined>(
    () => (initialFocus ? { lat: initialFocus.lat, lng: initialFocus.lng, zoom: initialFocus.zoom } : undefined),
    [initialFocus],
  );
  const [alertZone, setAlertZone] = useState<AlertZone | null>(null);
  const [showAlertArea, toggleAlertArea] = useShowAlertArea();
  const [alertPreset, setAlertPreset] = useState<AlertPresetRequest | null>(null);
  const [userCoords, setUserCoords] = useState<Draft | null>(null);
  const [locatingFocus, setLocatingFocus] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<NearbyRadiusKm>(DEFAULT_NEARBY_RADIUS_KM);
  const [sortBy, setSortBy] = useState<"nearest" | "recent">("nearest");
  const mapRef = useRef<HTMLDivElement>(null);
  const [locating, setLocating] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  // Deep-link from push notification clicks (/?sighting=<id> or /?scale=<id>)
  // on the client so the home route never reads request searchParams on the server.
  const deepLinkId = useSyncExternalStore(subscribeNoop, readDeepLinkId, () => null);
  const effectiveSelected = useMemo<Selection | null>(
    () => selected ?? (deepLinkId ? { id: deepLinkId, key: 0 } : null),
    [selected, deepLinkId],
  );

  // A sighting on a weigh scale shows as the scale being open, not a red pin on top of it.
  const { visible, scales } = useMemo<{ visible: VisibleSighting[]; scales: ScaleView[] }>(() => {
    const live: VisibleSighting[] = [];
    for (const s of all) {
      const state = sightingState(s.lastConfirmedAt, now, s.notThereVotes);
      if (state !== "gone") live.push({ ...s, state });
    }
    const folded = foldSightingsIntoScales(live, scaleReports);
    return { visible: folded.sightings, scales: buildScaleViews(folded.summaries, now) };
  }, [all, scaleReports, now]);

  const nearby = useMemo(
    () => (focusSpot ? summarizeNearby(focusSpot, visible, nearbyRadiusKm) : null),
    [focusSpot, visible, nearbyRadiusKm],
  );

  const orderedSightings = useMemo(() => {
    if (!focusSpot) {
      return visible.map((s) => ({ ...s, distanceLabel: null as string | null }));
    }
    const annotated = visible.map((s) => {
      const dist = distanceMeters(focusSpot, s);
      const bearing = compassDirection(focusSpot, s);
      return {
        ...s,
        distanceM: dist,
        distanceLabel: `${formatDistance(dist)} ${bearing}`,
      };
    });
    if (sortBy === "nearest") {
      annotated.sort((a, b) => a.distanceM - b.distanceM);
    }
    return annotated;
  }, [visible, focusSpot, sortBy]);

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const res = await action();
      setResult(res);
      if (res.ok) {
        setDraft(null);
        setMoving(null);
        setHint(null);
        router.refresh();
      }
    });
  }

  /** Focuses the map on a sighting from the list and opens its popup. */
  function showOnMap(id: string) {
    setSelected((prev) => ({ id, key: (prev?.key ?? 0) + 1 }));
    scrollToMap();
  }

  function scrollToMap() {
    const el = mapRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /** "Adjust location": puts a draggable pin on the sighting so it can be moved to the right spot. */
  function startAdjust(s: Sighting) {
    beginMove({ id: s.id, name: sightingName(s), from: { lat: s.lat, lng: s.lng }, kind: "sighting" });
  }

  /** "Adjust location" for a weigh scale whose icon is in the wrong spot. */
  function startAdjustScale(s: ScaleView) {
    beginMove({ id: s.id, name: scaleTitle(s), from: { lat: s.lat, lng: s.lng }, kind: "scale" });
  }

  function beginMove(next: Moving) {
    setResult(null);
    setSelected(null);
    const from = next.from;
    setMoving(next);
    setDraft(from);
    setFocusKey((k) => k + 1);
    setHint("Drag the pin to where it really is, or tap the map there (tap the pin to cancel). Then save below.");
    scrollToMap();
  }

  function cancelDraft() {
    setDraft(null);
    setMoving(null);
    setHint(null);
    setResult(null);
  }

  /** Focuses the map on a searched Alberta place and surfaces nearby DOT sightings. */
  function selectPlace(place: LocationSuggestion) {
    setLocationNote(null);
    setSortBy("nearest");
    setFocusSpot((prev) => ({
      lat: place.lat,
      lng: place.lng,
      label: place.label,
      kind: "search",
      zoom: place.zoom,
      key: (prev?.key ?? 0) + 1,
    }));
    scrollToMap();
  }

  /** Centers the map on the user's current location and shows nearby DOT sightings. */
  function locateMe() {
    setLocationNote(null);
    if (!navigator.geolocation) {
      setLocationNote("Your browser can't share its location. Try searching for a town or highway above.");
      return;
    }
    setLocatingFocus(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingFocus(false);
        const spot = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isInAlberta(spot.lat, spot.lng)) {
          setLocationNote(
            "You appear to be outside Alberta right now. Try searching for an Alberta town or highway above.",
          );
          return;
        }
        setUserCoords(spot);
        setSortBy("nearest");
        setFocusSpot((prev) => ({
          ...spot,
          label: "Your location",
          kind: "user",
          zoom: 12,
          key: (prev?.key ?? 0) + 1,
        }));
        scrollToMap();
      },
      (err) => {
        setLocatingFocus(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationNote("Location permission was denied. Enable it in your browser or search for a location above.");
        } else {
          setLocationNote("Couldn't get your location right now. Try again or search for a location above.");
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function clearFocus() {
    setFocusSpot(null);
    setLocationNote(null);
  }

  /**
   * Starts a report: drops a draggable pin at the user's location when they share it.
   * Location is optional — without it they just tap the map.
   */
  function startReport() {
    setResult(null);
    setMoving(null);
    const fallback = (why: string) => {
      setLocating(false);
      setHint(`${why} No problem — tap the map where you saw it, then drag the pin to the exact spot.`);
    };
    if (!navigator.geolocation) return fallback("Your browser can't share its location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const spot = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isInAlberta(spot.lat, spot.lng)) return fallback("You don't seem to be in Alberta right now.");
        setUserCoords(spot);
        setDraft(spot);
        setFocusKey((k) => k + 1);
        setHint(
          "Pin dropped at your location. Drag it to exactly where you saw them, tap the map to move it, or tap the pin to remove it.",
        );
      },
      () => fallback("Couldn't get your location."),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className="mt-4">
      {loadFailed ? (
        <p
          role="alert"
          className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          We couldn&apos;t load current sightings right now. You can still report one, and pins will show up again once
          the problem is fixed.
        </p>
      ) : null}

      <LocationSearch
        sightings={visible}
        now={now}
        bias={userCoords}
        onSelectPlace={selectPlace}
        onSelectSighting={(s) => showOnMap(s.id)}
      />

      {locationNote ? (
        <p
          role="status"
          className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          {locationNote}
        </p>
      ) : null}

      <div ref={mapRef} className="scroll-mt-4">
        <PreviewViewContext value={previewView}>
          <SightingsMap
            previewView={previewView}
            sightings={visible}
            scales={scales}
            now={now}
            draft={draft}
            focusKey={focusKey}
            selected={effectiveSelected}
            focusSpot={focusSpot}
            nearbyRadiusKm={nearbyRadiusKm}
            alertZone={alertZone}
            showAlertArea={showAlertArea}
            onToggleAlertArea={toggleAlertArea}
            locatingUser={locatingFocus}
            onLocateMe={locateMe}
            onClearFocus={clearFocus}
            onPick={(spot) => {
              setResult(null);
              if (isInAlberta(spot.lat, spot.lng)) {
                setDraft(spot);
                setHint(
                  moving
                    ? "Drag the pin to fine-tune the spot (or tap it to cancel), then save below."
                    : "Drag the blue pin to fine-tune the spot (or tap it to remove it), then send your report below.",
                );
              } else setResult({ ok: false, error: "Pick a spot inside Alberta." });
            }}
            onClearDraft={cancelDraft}
            moving={moving}
            onConfirm={(id) => run(() => confirmStillThere(id))}
            onNotThere={(id) => run(() => reportNotThere(id))}
            onScaleReport={(scaleId, status) => run(() => reportScaleStatus({ scaleId, status }))}
            onAdjust={(id) => {
              const s = visible.find((v) => v.id === id);
              if (s) return startAdjust(s);
              const scale = scales.find((v) => v.id === id);
              if (scale) startAdjustScale(scale);
            }}
            pending={pending}
          />
        </PreviewViewContext>
      </div>

      {focusSpot && nearby ? (
        <NearbySightingsPanel
          focusSpot={focusSpot}
          radiusKm={nearbyRadiusKm}
          onRadiusChange={setNearbyRadiusKm}
          onClear={clearFocus}
          onSelect={showOnMap}
          onSetupAlert={() =>
            setAlertPreset((prev) => ({
              lat: focusSpot.lat,
              lng: focusSpot.lng,
              label: focusSpot.label,
              radiusKm: nearbyRadiusKm,
              key: (prev?.key ?? 0) + 1,
            }))
          }
          nearby={nearby}
          now={now}
        />
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={startReport}
          disabled={locating}
          className="rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
        >
          {locating ? "Finding you…" : "Report a sighting near me"}
        </button>
        <PushAlertsControl
          focusSpot={focusSpot}
          userCoords={userCoords}
          presetRequest={alertPreset}
          onAlertZoneChange={setAlertZone}
        />
        {alertZone ? (
          <button
            type="button"
            aria-pressed={showAlertArea}
            onClick={toggleAlertArea}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {showAlertArea ? "Hide radius on map" : "Show radius on map"}
          </button>
        ) : null}
        <span className="text-xs text-slate-500 dark:text-slate-400">
          or tap anywhere on the map — sharing your location is optional.
        </span>
        {result ? (
          <p
            role="status"
            className={`text-sm ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
          >
            {result.ok ? result.message : result.error}
          </p>
        ) : null}
      </div>
      {hint && !result ? (
        <p
          role="status"
          className="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100"
        >
          {hint}
        </p>
      ) : null}

      {draft && moving ? (
        <MoveForm
          moving={moving}
          draft={draft}
          pending={pending}
          onCancel={cancelDraft}
          onSave={() =>
            run(() =>
              moving.kind === "scale"
                ? adjustScaleLocation({ scaleId: moving.id, ...draft })
                : adjustSightingLocation({ sightingId: moving.id, ...draft }),
            )
          }
        />
      ) : draft ? (
        <ReportForm
          draft={draft}
          pending={pending}
          onCancel={cancelDraft}
          onSubmit={(direction, note) => run(() => reportSighting({ ...draft, direction, note: note || null }))}
        />
      ) : null}

      <ScalesPanel
        scales={scales}
        now={now}
        pending={pending}
        onReport={(scaleId, status) => run(() => reportScaleStatus({ scaleId, status }))}
        onShowOnMap={showOnMap}
        onAdjust={startAdjustScale}
      />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Current sightings</h2>
        {focusSpot && visible.length > 1 ? (
          <div
            role="group"
            aria-label="Sort sightings"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <button
              type="button"
              aria-pressed={sortBy === "nearest"}
              onClick={() => setSortBy("nearest")}
              className={`rounded px-2 py-1 font-medium ${
                sortBy === "nearest"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              Nearest
            </button>
            <button
              type="button"
              aria-pressed={sortBy === "recent"}
              onClick={() => setSortBy("recent")}
              className={`rounded px-2 py-1 font-medium ${
                sortBy === "recent"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              Most recent
            </button>
          </div>
        ) : null}
      </div>
      <MonitoredSources />
      {orderedSightings.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {loadFailed ? "Sightings are temporarily unavailable." : "Nothing reported in the last 12 hours."}
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {orderedSightings.map((s) => (
            <li
              key={s.id}
              className={`rounded-lg border bg-white p-3 dark:bg-slate-900 ${
                s.state === "unconfirmed"
                  ? "border-slate-300 opacity-85 dark:border-slate-600"
                  : "border-red-200 dark:border-red-900"
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${
                    s.state === "active"
                      ? "bg-red-600"
                      : "border border-slate-800 bg-slate-500 dark:border-slate-100 dark:bg-slate-400"
                  }`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => showOnMap(s.id)}
                      title="Show on the map"
                      className="text-left font-medium hover:underline focus-visible:underline"
                    >
                      {sightingName(s)}
                    </button>
                    {s.distanceLabel ? (
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {s.distanceLabel}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {s.state === "active" ? "Confirmed" : "Unconfirmed — last seen"} {timeAgo(s.lastConfirmedAt, now)} ·{" "}
                    {s.confirmationCount} report
                    {s.confirmationCount === 1 ? "" : "s"}
                    {s.lowConfidence ? " · location approximate" : ""}
                    {s.notThereVotes ? ` · ${notThereText(s.notThereVotes)}` : ""}
                  </p>
                  {s.sourceLink ? (
                    <a
                      href={s.sourceLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
                    >
                      {s.sourceLink.kind === "post"
                        ? `View original ${s.sourceLink.platformLabel} post`
                        : s.sourceLink.platform === "reddit"
                          ? "From Reddit"
                          : `From the ${s.sourceLink.platformLabel} group`}
                    </a>
                  ) : null}
                  <SightingPhotos images={s.images} className="mt-2" />
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <a
                  href={googleMapsUrl(s.lat, s.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 rounded-md bg-blue-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-blue-700"
                >
                  Open in Google Maps
                </a>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => confirmStillThere(s.id))}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  Still there
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => reportNotThere(s.id))}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  Not there
                </button>
              </div>
              <button
                type="button"
                onClick={() => startAdjust(s)}
                className="mt-2 text-xs text-slate-600 underline hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                Wrong spot? Adjust location
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NearbySightingsPanel({
  focusSpot,
  radiusKm,
  onRadiusChange,
  onClear,
  onSelect,
  onSetupAlert,
  nearby,
  now,
}: {
  focusSpot: FocusSpot;
  radiusKm: NearbyRadiusKm;
  onRadiusChange: (r: NearbyRadiusKm) => void;
  onClear: () => void;
  onSelect: (id: string) => void;
  onSetupAlert: () => void;
  nearby: ReturnType<typeof summarizeNearby<VisibleSighting>>;
  now: number;
}) {
  const { withinRadius, closestOutside, activeWithinCount } = nearby;
  const unconfirmedCount = withinRadius.length - activeWithinCount;
  const preview = withinRadius.slice(0, 5);

  return (
    <section
      aria-label="Nearby DOT sightings"
      className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900 dark:bg-blue-950/40"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Nearby DOT spots · {focusSpot.label}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {withinRadius.length === 0
              ? `No DOT sightings reported within ${radiusKm} km.`
              : `${withinRadius.length} sighting${withinRadius.length === 1 ? "" : "s"} within ${radiusKm} km${
                  unconfirmedCount > 0 && activeWithinCount > 0
                    ? ` (${activeWithinCount} active, ${unconfirmedCount} unconfirmed)`
                    : activeWithinCount > 0
                      ? " (active)"
                      : " (unconfirmed)"
                }`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Nearby search radius"
            className="inline-flex rounded-md border border-blue-200 bg-white p-0.5 text-xs dark:border-blue-800 dark:bg-slate-900"
          >
            {NEARBY_RADII_KM.map((km) => (
              <button
                key={km}
                type="button"
                aria-pressed={radiusKm === km}
                onClick={() => onRadiusChange(km)}
                className={`rounded px-2 py-0.5 font-medium ${
                  radiusKm === km
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                {km} km
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onSetupAlert}
            className="rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            Alert me ({radiusKm} km)
          </button>
          <button
            type="button"
            onClick={onClear}
            className="rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-blue-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-blue-900/50 dark:hover:text-white"
          >
            Clear
          </button>
        </div>
      </div>

      {preview.length > 0 ? (
        <ul className="mt-2.5 divide-y divide-blue-100 rounded-md border border-blue-100 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {preview.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/70"
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    s.state === "active"
                      ? "bg-red-600"
                      : "border border-slate-800 bg-slate-500 dark:border-slate-100 dark:bg-slate-400"
                  }`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900 dark:text-slate-100">
                    {sightingName(s)}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {s.state === "active" ? "Confirmed" : "Unconfirmed"} {timeAgo(s.lastConfirmedAt, now)}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {formatDistance(s.distanceM)} {s.bearing}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : closestOutside ? (
        <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
          Closest in Alberta:{" "}
          <button
            type="button"
            onClick={() => onSelect(closestOutside.id)}
            className="font-medium text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
          >
            {sightingName(closestOutside)} ({formatDistance(closestOutside.distanceM)} {closestOutside.bearing})
          </button>
        </p>
      ) : null}
    </section>
  );
}

function sightingName(s: Pick<Sighting, "label" | "road" | "direction">): string {
  return `${s.label || s.road || "Reported location"}${s.direction ? ` · ${s.direction}` : ""}`;
}

function MoveForm({
  moving,
  draft,
  pending,
  onSave,
  onCancel,
}: {
  moving: Moving;
  draft: Draft;
  pending: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const km = distanceMeters(moving.from, draft) / 1000;
  const unchanged = km * 1000 < MOVE_RULES.minDistanceM;
  return (
    <form
      className="mt-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <p className="text-sm font-medium">Adjust location: {moving.name}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {unchanged
          ? "Drag the blue pin on the map, or tap where it really is."
          : `New spot is ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} from the old one.`}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {moving.kind === "scale"
          ? `Moves are anonymous and logged so mistakes can be undone. Scales stay within ${SCALE_MAX_FROM_OFFICIAL_M / 1000} km of the official location.`
          : 'Moves are anonymous and logged so mistakes can be undone. This doesn\'t restart the timer; use "Still there" for that.'}
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="submit"
          disabled={pending || unchanged}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save new location"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function ReportForm({
  draft,
  pending,
  onSubmit,
  onCancel,
}: {
  draft: Draft;
  pending: boolean;
  onSubmit: (direction: Direction | null, note: string) => void;
  onCancel: () => void;
}) {
  const [direction, setDirection] = useState<Direction | "">("");
  const [note, setNote] = useState("");

  return (
    <form
      className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(direction || null, note.trim());
      }}
    >
      <p className="text-sm font-medium">
        Report a sighting at {draft.lat.toFixed(4)}, {draft.lng.toFixed(4)}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Not quite right? Drag the blue pin on the map, tap a new spot, or tap the pin to remove it.
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Your report is anonymous. If someone already reported this spot, yours restarts its timer.
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Reports are for awareness, not for skipping inspections. Always stop when directed.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className="text-sm">
          Direction
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as Direction | "")}
            className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">Not sure</option>
            {DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-60 flex-1 text-sm">
          <span className="sr-only">Note</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder="Optional: e.g. Hwy 2 SB scales at Leduc"
            className="w-full rounded bg-transparent border border-slate-300 dark:border-slate-600 px-2 py-1"
          />
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {pending ? "Sending…" : "Report sighting"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
