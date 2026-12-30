"use client";

import dynamic from "next/dynamic";
import { type CSSProperties, use, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Sighting } from "@/dal/sightings";
import { distanceMeters, googleMapsUrl, isInAlberta } from "@/lib/geo";
import {
  albertaDateString,
  buildActivityBuckets,
  buildHeatPoints,
  clampDateToMax,
  computeHistoryWindow,
  formatAlbertaAxisTick,
  formatAlbertaDate,
  formatAlbertaDateTime,
  formatAlbertaTime,
  HEATMAP_RANGE,
  HISTORY_RANGES,
  type HistoricalSighting,
  type HistoryBounds,
  type HistoryRangeKey,
  type Hotspot,
  isValidDateString,
  rankHotspots,
  shiftDateString,
  sightingsAtTime,
  stepForTimestamp,
  timeBeforeSnapshot,
  timestampForStep,
} from "@/lib/history";
import { PLATFORM_LABELS, type SourcePlatform } from "@/lib/ingest/sources";
import { notThereText } from "@/lib/lifecycle";
import type { LocationSuggestion } from "@/lib/location-search";
import {
  compassDirection,
  DEFAULT_NEARBY_RADIUS_KM,
  formatDistance,
  NEARBY_RADII_KM,
  type NearbyRadiusKm,
  summarizeNearby,
} from "@/lib/nearby";
import { foldSightingsIntoScales } from "@/lib/scale-sightings";
import {
  type HistoricalScaleReport,
  latestScaleReportsAt,
  type ScaleReportSummary,
  scaleReportsInWindow,
} from "@/lib/scale-status";
import { getScale, scaleTitle } from "@/lib/scales";
import { HEAT_LEGEND_GRADIENT } from "./heatmap-overlay";
import { LocationSearch, type VisibleSighting } from "./location-search";
import { MapPreview } from "./map-preview";
import { buildScaleViews, type ScaleView, sourceLinkText } from "./scale-details";
import { SightingPhotos } from "./sighting-photos";
import type { Draft, FocusSpot, Selection } from "./sightings-explorer";

const SightingsMap = dynamic(() => import("./sightings-map"), {
  ssr: false,
  loading: () => <MapPreview />,
});

export type InitialHistoryPayload = {
  sightings: HistoricalSighting[];
  /** Weigh-scale open/closed reports that decide each scale's status in the window. */
  scaleReports: HistoricalScaleReport[];
  /** Usual hours and visitor-adjusted positions for every scale. */
  scaleSummaries: ScaleReportSummary[];
  bounds: HistoryBounds;
  range: HistoryRangeKey;
  endDate: string;
  nowMs: number;
  failed: boolean;
  scalesFailed: boolean;
};

type JumpStrategy = "end" | "preserve" | "peak-or-midday";
type HistoryView = "timeline" | "heatmap";

type WindowData = { items: HistoricalSighting[]; scaleReports: HistoricalScaleReport[] };
type WindowLoad = WindowData & { degraded: boolean };

const PLAYBACK_INTERVAL_MS = 450;
const BUCKET_COUNT = 48;

function windowCacheKey(fromIso: string, toIso: string): string {
  return `${fromIso}|${toIso}`;
}

function quantizeMinuteMs(ms: number): number {
  return Math.ceil(ms / 60_000) * 60_000;
}

export function HistoryExplorer({ data }: { data: Promise<InitialHistoryPayload> }) {
  const initial = use(data);
  const sliderId = useId();
  const dateId = useId();

  const todayDate = useMemo(() => albertaDateString(initial.nowMs), [initial.nowMs]);
  const earliestDate = useMemo(
    () => (initial.bounds.earliestAt ? albertaDateString(new Date(initial.bounds.earliestAt).getTime()) : undefined),
    [initial.bounds.earliestAt],
  );

  const initialWindow = useMemo(
    () => computeHistoryWindow(initial.range, initial.endDate, initial.nowMs),
    [initial.range, initial.endDate, initial.nowMs],
  );

  const [range, setRange] = useState<HistoryRangeKey>(initial.range);
  const [endDate, setEndDate] = useState<string>(initial.endDate);
  const [history, setHistory] = useState<HistoricalSighting[]>(initial.sightings);
  const [scaleHistory, setScaleHistory] = useState<HistoricalScaleReport[]>(initial.scaleReports);
  const [loadFailed, setLoadFailed] = useState<boolean>(initial.failed);
  const [loadingWindow, setLoadingWindow] = useState(false);
  const [step, setStep] = useState<number>(initialWindow.stepCount);
  const [playing, setPlaying] = useState(false);

  const [selected, setSelected] = useState<Selection | null>(null);
  const [focusSpot, setFocusSpot] = useState<FocusSpot | null>(null);
  const [userCoords, setUserCoords] = useState<Draft | null>(null);
  const [locatingFocus, setLocatingFocus] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<NearbyRadiusKm>(DEFAULT_NEARBY_RADIUS_KM);
  const [sortBy, setSortBy] = useState<"nearest" | "recent">("nearest");

  const [view, setView] = useState<HistoryView>("timeline");
  const [heatHistory, setHeatHistory] = useState<HistoricalSighting[] | null>(null);
  const [heatLoading, setHeatLoading] = useState(false);
  const [heatFailed, setHeatFailed] = useState(false);

  const mapRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const heatAbortRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<Map<string, WindowData>>(
    new Map(
      initial.failed || initial.scalesFailed
        ? []
        : [
            [
              windowCacheKey(
                new Date(initialWindow.startMs).toISOString(),
                new Date(quantizeMinuteMs(initialWindow.endMs)).toISOString(),
              ),
              { items: initial.sightings, scaleReports: initial.scaleReports },
            ],
          ],
    ),
  );

  useEffect(
    () => () => {
      abortRef.current?.abort();
      heatAbortRef.current?.abort();
    },
    [],
  );

  const window = useMemo(() => computeHistoryWindow(range, endDate, initial.nowMs), [range, endDate, initial.nowMs]);
  const clampedStep = Math.min(step, window.stepCount);
  const selectedMs = timestampForStep(window, clampedStep);

  const isPlaying = playing && window.stepCount > 0;

  useEffect(() => {
    if (!isPlaying) return;
    const id = globalThis.setInterval(() => {
      setStep((prev) => {
        if (prev >= window.stepCount) {
          setPlaying(false);
          return window.stepCount;
        }
        const next = prev + 1;
        if (next >= window.stepCount) setPlaying(false);
        return next;
      });
    }, PLAYBACK_INTERVAL_MS);
    return () => globalThis.clearInterval(id);
  }, [isPlaying, window.stepCount]);

  // Each scale as it stood at the selected time: the newest report made before it decides.
  // A sighting on a scale shows as the scale being open, not a red pin on top of it.
  const { snapshot, scales } = useMemo<{ snapshot: VisibleSighting[]; scales: ScaleView[] }>(() => {
    const latest = latestScaleReportsAt(scaleHistory, selectedMs);
    const summaries = initial.scaleSummaries.map((r) => ({ ...r, latest: latest.get(r.scaleId) ?? null }));
    const folded = foldSightingsIntoScales(sightingsAtTime(history, selectedMs), summaries);
    return { snapshot: folded.sightings, scales: buildScaleViews(folded.summaries, selectedMs) };
  }, [history, scaleHistory, selectedMs, initial.scaleSummaries]);

  const { activeCount, unconfirmedCount } = useMemo(() => {
    let active = 0;
    for (const s of snapshot) {
      if (s.state === "active") active++;
    }
    return { activeCount: active, unconfirmedCount: snapshot.length - active };
  }, [snapshot]);

  // Scale reports only decide a scale's status for a few hours, so mark each one
  // on the timeline; otherwise one from days ago can't be found by scrubbing.
  const windowScaleReports = useMemo(
    () => scaleReportsInWindow(scaleHistory, window.startMs, window.endMs),
    [scaleHistory, window.startMs, window.endMs],
  );

  const activity = useMemo(
    () => buildActivityBuckets(history, window.startMs, window.endMs, BUCKET_COUNT),
    [history, window.startMs, window.endMs],
  );

  const axisTicks = useMemo(() => {
    const count = 4;
    const span = window.endMs - window.startMs;
    return Array.from({ length: count + 1 }, (_, i) => {
      const ms = Math.round(window.startMs + (span * i) / count);
      return { key: i, label: formatAlbertaAxisTick(ms, window.range) };
    });
  }, [window.startMs, window.endMs, window.range]);

  const nearby = useMemo(
    () => (focusSpot ? summarizeNearby(focusSpot, snapshot, nearbyRadiusKm) : null),
    [focusSpot, snapshot, nearbyRadiusKm],
  );

  const orderedSightings = useMemo(() => {
    if (!focusSpot) {
      return snapshot.map((s) => ({ ...s, distanceLabel: null as string | null }));
    }
    const annotated = snapshot.map((s) => {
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
  }, [snapshot, focusSpot, sortBy]);

  const heatWindow = useMemo(
    () => computeHistoryWindow(HEATMAP_RANGE, todayDate, initial.nowMs),
    [todayDate, initial.nowMs],
  );
  const heatPoints = useMemo(
    () => (heatHistory ? buildHeatPoints(heatHistory, heatWindow.startMs, heatWindow.endMs) : []),
    [heatHistory, heatWindow.startMs, heatWindow.endMs],
  );
  const hotspots = useMemo(() => rankHotspots(heatPoints), [heatPoints]);
  const heatReportCount = useMemo(() => heatPoints.reduce((sum, p) => sum + p.weight, 0), [heatPoints]);

  /** Fetches one window from the history API, reusing earlier successful loads. */
  async function fetchWindow(fromIso: string, toIso: string, signal: AbortSignal): Promise<WindowLoad> {
    const key = windowCacheKey(fromIso, toIso);
    const cached = cacheRef.current.get(key);
    if (cached) return { ...cached, degraded: false };
    const params = new URLSearchParams({ from: fromIso, to: toIso });
    const res = await fetch(`/api/sightings/history?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as {
      sightings: HistoricalSighting[];
      scaleReports?: HistoricalScaleReport[];
      degraded?: boolean;
      scalesDegraded?: boolean;
    };
    const items = Array.isArray(body.sightings) ? body.sightings : [];
    const scaleReports = Array.isArray(body.scaleReports) ? body.scaleReports : [];
    if (!body.degraded && !body.scalesDegraded) cacheRef.current.set(key, { items, scaleReports });
    return { items, scaleReports, degraded: Boolean(body.degraded) };
  }

  async function showHeatmap() {
    setView("heatmap");
    setPlaying(false);
    setSelected(null);
    if (heatHistory && !heatFailed) return;

    heatAbortRef.current?.abort();
    const controller = new AbortController();
    heatAbortRef.current = controller;
    setHeatLoading(true);
    try {
      const { items, degraded } = await fetchWindow(
        new Date(heatWindow.startMs).toISOString(),
        new Date(quantizeMinuteMs(heatWindow.endMs)).toISOString(),
        controller.signal,
      );
      setHeatHistory(items);
      setHeatFailed(degraded);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("[history] failed to load heat map", error);
      setHeatFailed(true);
    } finally {
      if (!controller.signal.aborted) setHeatLoading(false);
    }
  }

  function changeView(next: HistoryView) {
    if (next === view) return;
    if (next === "heatmap") {
      void showHeatmap();
    } else {
      setView("timeline");
    }
  }

  function focusHotspot(spot: Hotspot) {
    setFocusSpot((prev) => ({
      lat: spot.lat,
      lng: spot.lng,
      label: sightingName(spot),
      kind: "search",
      zoom: 12,
      key: (prev?.key ?? 0) + 1,
    }));
    scrollToMap();
  }

  function applyStepStrategy(
    nextWindow: ReturnType<typeof computeHistoryWindow>,
    nextSightings: HistoricalSighting[],
    strategy: JumpStrategy,
    previousMs: number,
  ) {
    if (strategy === "end") {
      setStep(nextWindow.stepCount);
      return;
    }
    if (strategy === "preserve") {
      setStep(stepForTimestamp(nextWindow, previousMs));
      return;
    }
    const summary = buildActivityBuckets(nextSightings, nextWindow.startMs, nextWindow.endMs, BUCKET_COUNT);
    if (summary.peak) {
      setStep(stepForTimestamp(nextWindow, summary.peak.atMs));
    } else {
      setStep(Math.round(nextWindow.stepCount / 2));
    }
  }

  async function loadWindow(nextRange: HistoryRangeKey, nextEndDate: string, strategy: JumpStrategy) {
    setPlaying(false);
    setSelected(null);
    const previousMs = selectedMs;
    const nextWindow = computeHistoryWindow(nextRange, nextEndDate, initial.nowMs);

    setRange(nextWindow.range);
    setEndDate(nextWindow.endDate);

    const fromIso = new Date(nextWindow.startMs).toISOString();
    const toIso = new Date(quantizeMinuteMs(nextWindow.endMs)).toISOString();
    const key = windowCacheKey(fromIso, toIso);

    const cached = cacheRef.current.get(key);
    if (cached) {
      abortRef.current?.abort();
      setLoadingWindow(false);
      setHistory(cached.items);
      setScaleHistory(cached.scaleReports);
      setLoadFailed(false);
      applyStepStrategy(nextWindow, cached.items, strategy, previousMs);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadingWindow(true);

    try {
      const { items, scaleReports, degraded } = await fetchWindow(fromIso, toIso, controller.signal);
      setHistory(items);
      setScaleHistory(scaleReports);
      setLoadFailed(degraded);
      applyStepStrategy(nextWindow, items, strategy, previousMs);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("[history] failed to load range", error);
      setLoadFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoadingWindow(false);
    }
  }

  function handleRangeChange(nextRange: HistoryRangeKey) {
    if (nextRange === range) return;
    void loadWindow(nextRange, endDate, "preserve");
  }

  function handleDateChange(rawDate: string) {
    if (!isValidDateString(rawDate)) return;
    const clamped = clampDateToMax(rawDate, todayDate);
    const strategy: JumpStrategy = clamped === todayDate ? "end" : "peak-or-midday";
    void loadWindow(range, clamped, strategy);
  }

  function shiftWindowDays(deltaDays: number) {
    const shifted = shiftDateString(window.endDate, deltaDays);
    const clamped = clampDateToMax(shifted, todayDate);
    if (clamped === window.endDate) return;
    const strategy: JumpStrategy = clamped === todayDate ? "end" : "peak-or-midday";
    void loadWindow(range, clamped, strategy);
  }

  function jumpToLatest() {
    if (window.endDate === todayDate) {
      setPlaying(false);
      setStep(window.stepCount);
    } else {
      void loadWindow(range, todayDate, "end");
    }
  }

  function togglePlayback() {
    if (window.stepCount === 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (clampedStep >= window.stepCount) {
      setStep(0);
    }
    setPlaying(true);
  }

  function stepBy(delta: number) {
    setPlaying(false);
    setStep((prev) => Math.max(0, Math.min(window.stepCount, prev + delta)));
  }

  function scrollToMap() {
    const el = mapRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function showOnMap(id: string) {
    setSelected((prev) => ({ id, key: (prev?.key ?? 0) + 1 }));
    scrollToMap();
  }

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

  function locateMe() {
    setLocationNote(null);
    if (!navigator.geolocation) {
      setLocationNote("Your browser can't share its location. Try searching for a town or highway below.");
      return;
    }
    setLocatingFocus(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingFocus(false);
        const spot = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isInAlberta(spot.lat, spot.lng)) {
          setLocationNote(
            "You appear to be outside Alberta right now. Try searching for an Alberta town or highway below.",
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
          setLocationNote("Location permission was denied. Enable it in your browser or search for a location below.");
        } else {
          setLocationNote("Couldn't get your location right now. Try again or search for a location below.");
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function clearFocus() {
    setFocusSpot(null);
    setLocationNote(null);
  }

  function jumpToScaleReport(report: HistoricalScaleReport) {
    setPlaying(false);
    // Round up so the selected time is at or after the report, where it decides the status.
    const atMs = new Date(report.at).getTime();
    const step = stepForTimestamp(window, atMs);
    setStep(window.startMs + step * window.stepMs < atMs ? Math.min(window.stepCount, step + 1) : step);
  }

  const sliderMax = Math.max(1, window.stepCount);
  const sliderStyle = {
    "--attr-min": 0,
    "--attr-max": sliderMax,
    "--control-value": clampedStep,
  } as CSSProperties;

  const formattedSelected = formatAlbertaDateTime(selectedMs);
  const sliderValueText = `${formattedSelected}, ${snapshot.length} ${snapshot.length === 1 ? "sighting" : "sightings"}`;
  const activeBucketIndex =
    window.endMs > window.startMs
      ? Math.round(((selectedMs - window.startMs) / (window.endMs - window.startMs)) * (activity.buckets.length - 1))
      : activity.buckets.length - 1;
  const canStepForwardDay = window.endDate < todayDate;
  const atLatest = window.endDate === todayDate && clampedStep === window.stepCount;
  const stepDaySpan = window.range === "1d" ? 1 : window.range === "3d" ? 3 : window.range === "7d" ? 7 : 14;

  return (
    <div className="mt-4">
      <div
        role="group"
        aria-label="History view"
        className="mb-3 inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <button
          type="button"
          aria-pressed={view === "timeline"}
          onClick={() => changeView("timeline")}
          className={`rounded px-3 py-1 font-medium transition-colors ${
            view === "timeline"
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          }`}
        >
          Timeline
        </button>
        <button
          type="button"
          aria-pressed={view === "heatmap"}
          onClick={() => changeView("heatmap")}
          className={`rounded px-3 py-1 font-medium transition-colors ${
            view === "heatmap"
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          }`}
        >
          Heat map · 30 days
        </button>
      </div>

      {view === "heatmap" ? (
        <HeatmapSummary
          loading={heatLoading}
          failed={heatFailed}
          startDate={heatWindow.startDate}
          endDate={heatWindow.endDate}
          reportCount={heatReportCount}
          sightingCount={heatPoints.length}
        />
      ) : null}

      {view === "timeline" && loadFailed ? (
        <p
          role="alert"
          className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          We couldn&apos;t load sightings for this date range right now. Please try another date or check back shortly.
        </p>
      ) : null}

      <section
        hidden={view !== "timeline"}
        aria-label="Timeline controls"
        className="mb-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Time window"
            className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {HISTORY_RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                aria-pressed={range === r.key}
                onClick={() => handleRangeChange(r.key)}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  range === r.key
                    ? "bg-red-600 text-white"
                    : "text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftWindowDays(-stepDaySpan)}
              aria-label={`Previous ${stepDaySpan === 1 ? "day" : `${stepDaySpan} days`}`}
              title={`Back ${stepDaySpan === 1 ? "1 day" : `${stepDaySpan} days`}`}
              className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              ‹ Prev
            </button>
            <label htmlFor={dateId} className="sr-only">
              {window.range === "1d" ? "Select date" : "Select end date"}
            </label>
            <input
              id={dateId}
              type="date"
              value={window.endDate}
              min={earliestDate}
              max={todayDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={!canStepForwardDay}
              onClick={() => shiftWindowDays(stepDaySpan)}
              aria-label={`Next ${stepDaySpan === 1 ? "day" : `${stepDaySpan} days`}`}
              title={`Forward ${stepDaySpan === 1 ? "1 day" : `${stepDaySpan} days`}`}
              className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Next ›
            </button>
            {!atLatest ? (
              <button
                type="button"
                onClick={jumpToLatest}
                className="rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-900/60"
              >
                Latest
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <output
              htmlFor={sliderId}
              className="block text-base font-semibold tracking-tight text-slate-950 dark:text-white"
            >
              {formattedSelected}
            </output>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
              {loadingWindow ? (
                <span>Loading sightings…</span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
                    {activeCount} active
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full border border-slate-700 bg-slate-400 dark:border-slate-200"
                      aria-hidden="true"
                    />
                    {unconfirmedCount} unconfirmed
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    · {history.length} total in{" "}
                    {window.range === "1d"
                      ? formatAlbertaDate(window.endDate)
                      : `${formatAlbertaDate(window.startDate)}–${formatAlbertaDate(window.endDate)}`}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepBy(-1)}
              disabled={clampedStep <= 0}
              aria-label={`Step back ${window.stepLabel}`}
              title={`Back ${window.stepLabel}`}
              className="rounded-md border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              −{window.stepLabel}
            </button>
            <button
              type="button"
              onClick={togglePlayback}
              disabled={window.stepCount === 0 || loadingWindow}
              aria-pressed={isPlaying}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              {isPlaying ? (
                <>
                  <PauseIcon className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <PlayIcon className="h-3.5 w-3.5" />
                  Play
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => stepBy(1)}
              disabled={clampedStep >= window.stepCount}
              aria-label={`Step forward ${window.stepLabel}`}
              title={`Forward ${window.stepLabel}`}
              className="rounded-md border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              +{window.stepLabel}
            </button>
          </div>
        </div>

        {/* Activity histogram directly aligned over the slider track */}
        <div
          aria-hidden="true"
          className="mt-3 flex h-10 items-end gap-0.5 px-2"
          title="Sightings over this time window — click any bar to jump there"
        >
          {activity.buckets.map((bucket, idx) => {
            const heightPct =
              activity.maxTotal > 0 ? Math.max(8, Math.round((bucket.total / activity.maxTotal) * 100)) : 8;
            const isCurrent = idx === activeBucketIndex;
            const hasSightings = bucket.total > 0;
            const activeRatio = hasSightings ? bucket.active / bucket.total : 0;
            return (
              <button
                key={bucket.atMs}
                type="button"
                tabIndex={-1}
                onClick={() => {
                  setPlaying(false);
                  setStep(stepForTimestamp(window, bucket.atMs));
                }}
                title={`${formatAlbertaDateTime(bucket.atMs)}: ${bucket.total} ${bucket.total === 1 ? "sighting" : "sightings"}`}
                className="group flex h-full flex-1 cursor-pointer items-end focus:outline-none"
              >
                <span
                  style={{ height: `${hasSightings ? heightPct : 10}%` }}
                  className={`block w-full rounded-t-xs transition-colors ${
                    isCurrent
                      ? "bg-red-600 dark:bg-red-400"
                      : hasSightings
                        ? activeRatio > 0
                          ? "bg-red-400/75 group-hover:bg-red-500 dark:bg-red-500/65 dark:group-hover:bg-red-400"
                          : "bg-slate-400/80 group-hover:bg-slate-500 dark:bg-slate-500/80 dark:group-hover:bg-slate-400"
                        : "bg-slate-200 group-hover:bg-slate-300 dark:bg-slate-800 dark:group-hover:bg-slate-700"
                  }`}
                />
              </button>
            );
          })}
        </div>

        {windowScaleReports.length > 0 ? (
          <div aria-hidden="true" className="relative mx-2 mt-1 h-2.5" title="Weigh scale reports">
            {windowScaleReports.map((r) => {
              const atMs = new Date(r.at).getTime();
              const span = Math.max(1, window.endMs - window.startMs);
              const left = Math.min(100, Math.max(0, ((atMs - window.startMs) / span) * 100));
              return (
                <button
                  key={`${r.scaleId}-${r.at}-${r.status}`}
                  type="button"
                  tabIndex={-1}
                  onClick={() => jumpToScaleReport(r)}
                  title={scaleReportLabel(r)}
                  style={{ left: `${left}%` }}
                  className={`absolute top-0 h-2.5 w-1.5 -translate-x-1/2 cursor-pointer rounded-xs ${
                    r.status === "open" ? "bg-emerald-500 hover:bg-emerald-600" : "bg-slate-500 hover:bg-slate-700"
                  }`}
                />
              );
            })}
          </div>
        ) : null}

        <div className="px-0.5">
          <label htmlFor={sliderId} className="sr-only">
            Timeline date and time
          </label>
          <input
            id={sliderId}
            type="range"
            className="history-slider"
            min={0}
            max={sliderMax}
            step={1}
            value={clampedStep}
            disabled={window.stepCount === 0}
            style={sliderStyle}
            aria-valuetext={sliderValueText}
            onChange={(e) => {
              setPlaying(false);
              setStep(Number(e.target.value));
            }}
          />
          <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400" aria-hidden="true">
            {axisTicks.map((t) => (
              <span key={t.key}>{t.label}</span>
            ))}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {earliestDate
              ? `Recorded history goes back to ${formatAlbertaDate(earliestDate)} (${initial.bounds.totalSightings} total sightings).`
              : "No historical sightings recorded yet."}
          </span>
          {snapshot.length === 0 && activity.peak ? (
            <button
              type="button"
              onClick={() => {
                if (!activity.peak) return;
                setPlaying(false);
                setStep(stepForTimestamp(window, activity.peak.atMs));
              }}
              className="font-medium text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
            >
              Jump to busiest time ({formatAlbertaDateTime(activity.peak.atMs)} · {activity.peak.total})
            </button>
          ) : null}
        </div>
        {windowScaleReports.length > 0 ? (
          <details className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            <summary className="cursor-pointer font-medium">
              Weigh scale reports in this window ({windowScaleReports.length})
            </summary>
            <ul className="mt-1 space-y-0.5">
              {[...windowScaleReports].reverse().map((r) => (
                <li key={`${r.scaleId}-${r.at}-${r.status}`}>
                  <button
                    type="button"
                    onClick={() => jumpToScaleReport(r)}
                    className="text-left text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
                  >
                    {scaleReportLabel(r)}
                  </button>
                  {r.sourceLink ? (
                    <>
                      {" · "}
                      <a
                        href={r.sourceLink.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
                      >
                        View {sourceLinkText(r.sourceLink)}
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <div ref={mapRef} className="scroll-mt-4">
        <SightingsMap
          mode="history"
          sightings={view === "heatmap" ? [] : snapshot}
          scales={view === "heatmap" ? [] : scales}
          heatPoints={view === "heatmap" ? heatPoints : undefined}
          now={selectedMs}
          selected={selected}
          focusSpot={focusSpot}
          nearbyRadiusKm={view === "timeline" ? nearbyRadiusKm : null}
          locatingUser={locatingFocus}
          onLocateMe={locateMe}
          onClearFocus={clearFocus}
        />
      </div>

      {view === "heatmap" ? (
        <HotspotList hotspots={hotspots} loading={heatLoading} failed={heatFailed} onSelect={focusHotspot} />
      ) : null}

      <div className="mt-3" hidden={view !== "timeline"}>
        <LocationSearch
          sightings={snapshot}
          now={selectedMs}
          bias={userCoords}
          onSelectPlace={selectPlace}
          onSelectSighting={(s) => showOnMap(s.id)}
        />
      </div>

      {locationNote ? (
        <p
          role="status"
          className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          {locationNote}
        </p>
      ) : null}

      {view === "timeline" && focusSpot && nearby ? (
        <HistoryNearbyPanel
          focusSpot={focusSpot}
          radiusKm={nearbyRadiusKm}
          onRadiusChange={setNearbyRadiusKm}
          onClear={clearFocus}
          onSelect={showOnMap}
          nearby={nearby}
          snapshotMs={selectedMs}
        />
      ) : null}

      <div className={view === "timeline" ? "" : "hidden"}>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold">Sightings at {formattedSelected}</h2>
            {focusSpot && snapshot.length > 1 ? (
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
        </div>

        {orderedSightings.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {loadFailed
              ? "Historical sightings are temporarily unavailable."
              : history.length > 0
                ? "No DOT sightings were active at this exact time. Drag the slider to a highlighted bar above to inspect other times."
                : "No DOT sightings were recorded during this date range."}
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
                    aria-hidden="true"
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
                      {s.state === "active" ? "Confirmed" : "Unconfirmed — last seen"}{" "}
                      {timeBeforeSnapshot(s.lastConfirmedAt, selectedMs)} (
                      {formatAlbertaTime(new Date(s.lastConfirmedAt).getTime())}) · {s.confirmationCount} report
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
                    className="rounded-md bg-blue-600 px-3 py-1.5 text-center text-sm font-medium text-white hover:bg-blue-700"
                  >
                    Open in Google Maps
                  </a>
                  <button
                    type="button"
                    onClick={() => showOnMap(s.id)}
                    className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                  >
                    Show on map
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function HeatmapSummary({
  loading,
  failed,
  startDate,
  endDate,
  reportCount,
  sightingCount,
}: {
  loading: boolean;
  failed: boolean;
  startDate: string;
  endDate: string;
  reportCount: number;
  sightingCount: number;
}) {
  return (
    <section
      aria-label="Heat map summary"
      className="mb-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-700 dark:bg-slate-900"
    >
      {failed ? (
        <p
          role="alert"
          className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          We couldn&apos;t load the last 30 days of sightings right now. Please check back shortly.
        </p>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-base font-semibold tracking-tight text-slate-950 dark:text-white">
            Where DOT checks were reported, {formatAlbertaDate(startDate)}–{formatAlbertaDate(endDate)}
          </p>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            {loading
              ? "Loading the last 30 days…"
              : `${reportCount} ${reportCount === 1 ? "report" : "reports"} across ${sightingCount} ${
                  sightingCount === 1 ? "spot" : "spots"
                }. Darker red means more reports.`}
          </p>
        </div>
        <div className="w-44 text-[11px] text-slate-500 dark:text-slate-400">
          <span
            aria-hidden="true"
            className="block h-2.5 rounded-full ring-1 ring-slate-200 dark:ring-slate-700"
            style={{ background: HEAT_LEGEND_GRADIENT }}
          />
          <span className="mt-0.5 flex justify-between">
            <span>Fewer reports</span>
            <span>More</span>
          </span>
        </div>
      </div>
    </section>
  );
}

function HotspotList({
  hotspots,
  loading,
  failed,
  onSelect,
}: {
  hotspots: Hotspot[];
  loading: boolean;
  failed: boolean;
  onSelect: (spot: Hotspot) => void;
}) {
  return (
    <section aria-label="Busiest spots in the last 30 days" className="mt-6">
      <h2 className="text-lg font-semibold">Busiest spots · last 30 days</h2>
      {loading ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Loading…</p>
      ) : hotspots.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {failed ? "The heat map is temporarily unavailable." : "No DOT sightings were reported in the last 30 days."}
        </p>
      ) : (
        <ol className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
          {hotspots.map((spot, i) => (
            <li key={`${spot.lat},${spot.lng}`} className="flex items-center gap-3 px-3 py-2.5">
              <span className="w-5 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onSelect(spot)}
                  title="Show on the map"
                  className="block max-w-full truncate text-left font-medium hover:underline focus-visible:underline"
                >
                  {sightingName(spot)}
                </button>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {spot.reports} {spot.reports === 1 ? "report" : "reports"}
                  {spot.sightings > 1 ? ` · ${spot.sightings} sightings nearby` : ""} · last{" "}
                  {formatAlbertaDate(new Date(spot.lastReportedAt).getTime())}
                </p>
              </div>
              <a
                href={googleMapsUrl(spot.lat, spot.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-xs text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
              >
                Google Maps
              </a>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function HistoryNearbyPanel({
  focusSpot,
  radiusKm,
  onRadiusChange,
  onClear,
  onSelect,
  nearby,
  snapshotMs,
}: {
  focusSpot: FocusSpot;
  radiusKm: NearbyRadiusKm;
  onRadiusChange: (r: NearbyRadiusKm) => void;
  onClear: () => void;
  onSelect: (id: string) => void;
  nearby: ReturnType<typeof summarizeNearby<VisibleSighting>>;
  snapshotMs: number;
}) {
  const { withinRadius, closestOutside, activeWithinCount } = nearby;
  const unconfirmedCount = withinRadius.length - activeWithinCount;
  const preview = withinRadius.slice(0, 5);

  return (
    <section
      aria-label="Nearby historical DOT sightings"
      className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900 dark:bg-blue-950/40"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Nearby DOT spots · {focusSpot.label}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {withinRadius.length === 0
              ? `No DOT sightings within ${radiusKm} km at this time.`
              : `${withinRadius.length} sighting${withinRadius.length === 1 ? "" : "s"} within ${radiusKm} km${
                  unconfirmedCount > 0 && activeWithinCount > 0
                    ? ` (${activeWithinCount} active, ${unconfirmedCount} unconfirmed)`
                    : activeWithinCount > 0
                      ? " (active)"
                      : " (unconfirmed)"
                }`}
          </p>
        </div>

        <div className="flex items-center gap-2">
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
                    {s.state === "active" ? "Confirmed" : "Unconfirmed"}{" "}
                    {timeBeforeSnapshot(s.lastConfirmedAt, snapshotMs)}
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

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className={className}>
      <path d="M4.25 2.75a.75.75 0 0 1 1.13-.65l7.5 4.5a.75.75 0 0 1 0 1.3l-7.5 4.5a.75.75 0 0 1-1.13-.65v-9Z" />
    </svg>
  );
}

function PauseIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className={className}>
      <rect x="3.5" y="2.5" width="3.25" height="11" rx="0.75" />
      <rect x="9.25" y="2.5" width="3.25" height="11" rx="0.75" />
    </svg>
  );
}

/** "Ardrossan scale (Hwy 16) open · Sat, Dec 12, 10:15 AM · Facebook". */
function scaleReportLabel(report: HistoricalScaleReport): string {
  const scale = getScale(report.scaleId);
  const name = scale ? scaleTitle(scale) : report.scaleId;
  const source =
    report.source === "manual"
      ? "Community report"
      : (PLATFORM_LABELS[report.source as SourcePlatform] ?? report.source);
  return `${name} ${report.status} · ${formatAlbertaDateTime(new Date(report.at).getTime())} · ${source}`;
}
