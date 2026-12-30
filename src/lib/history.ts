import type { Sighting } from "@/dal/sightings";
import { distanceMeters } from "@/lib/geo";
import type { SightingImage } from "@/lib/images";
import type { SourceLink } from "@/lib/ingest/sources";
import { type SightingState, sightingState } from "@/lib/lifecycle";

/** All sightings are in Alberta, so calendar dates and timeline labels use Mountain Time. */
export const HISTORY_TIME_ZONE = "America/Edmonton";

/** Hard upper bound on any single history API request (covers the 30-day preset + DST). */
export const MAX_HISTORY_WINDOW_DAYS = 31;
export const MAX_HISTORY_WINDOW_MS = MAX_HISTORY_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export const HISTORY_RANGES = [
  { key: "1d", days: 1, stepMinutes: 15, label: "1 day", stepLabel: "15 min" },
  { key: "3d", days: 3, stepMinutes: 30, label: "3 days", stepLabel: "30 min" },
  { key: "7d", days: 7, stepMinutes: 60, label: "7 days", stepLabel: "1 hr" },
  { key: "30d", days: 30, stepMinutes: 180, label: "30 days", stepLabel: "3 hr" },
] as const;

export type HistoryRangeKey = (typeof HISTORY_RANGES)[number]["key"];
export const DEFAULT_HISTORY_RANGE: HistoryRangeKey = "7d";

export type HistoricalSighting = {
  id: string;
  lat: number;
  lng: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  lowConfidence: boolean;
  firstReportedAt: string;
  lastConfirmedAt: string;
  /** Sorted ascending ISO timestamps of every sighting/confirmation report. */
  confirmations: string[];
  /** Sorted ascending ISO timestamps of unique "Not there" votes (deduped per confirmation). */
  notThereEvents: string[];
  sourceLink: SourceLink | null;
  /** Photo links from the posts behind it; old ones are hidden once their links expire. */
  images?: SightingImage[];
};

export type HistoryBounds = {
  earliestAt: string | null;
  totalSightings: number;
};

export type HistorySnapshotSighting = Sighting & {
  state: Exclude<SightingState, "gone">;
};

export type HistoryWindow = {
  range: HistoryRangeKey;
  startDate: string;
  endDate: string;
  startMs: number;
  endMs: number;
  stepMs: number;
  stepCount: number;
  stepLabel: string;
};

export type ActivityBucket = {
  atMs: number;
  active: number;
  unconfirmed: number;
  total: number;
};

export type ActivitySummary = {
  buckets: ActivityBucket[];
  maxTotal: number;
  peak: ActivityBucket | null;
};

export type RawReportEvent = {
  kind: "sighting" | "not_there";
  at: string | Date;
  voter?: string | null;
};

export function isHistoryRangeKey(value: string | null | undefined): value is HistoryRangeKey {
  return HISTORY_RANGES.some((r) => r.key === value);
}

export function rangeConfig(range: HistoryRangeKey) {
  return HISTORY_RANGES.find((r) => r.key === range) ?? HISTORY_RANGES[2];
}

/**
 * Turns a sighting's chronological report log into sorted confirmation and
 * deduplicated "Not there" timestamps without exposing any voter identifier.
 */
export function normalizeReportEvents(
  events: RawReportEvent[],
  fallbackFirstReportedAt: string | Date,
  fallbackLastConfirmedAt: string | Date,
): { confirmations: string[]; notThereEvents: string[] } {
  const sorted = [...events]
    .map((e) => ({ kind: e.kind, ms: new Date(e.at).getTime(), voter: e.voter ?? null }))
    .filter((e) => Number.isFinite(e.ms))
    .sort((a, b) => a.ms - b.ms);

  const confirmations: string[] = [];
  const notThereEvents: string[] = [];
  const seenVoters = new Set<string>();

  for (const event of sorted) {
    if (event.kind === "sighting") {
      confirmations.push(new Date(event.ms).toISOString());
      seenVoters.clear();
    } else if (event.kind === "not_there") {
      if (event.voter && seenVoters.has(event.voter)) continue;
      if (event.voter) seenVoters.add(event.voter);
      notThereEvents.push(new Date(event.ms).toISOString());
    }
  }

  if (confirmations.length === 0) {
    const firstMs = new Date(fallbackFirstReportedAt).getTime();
    const lastMs = new Date(fallbackLastConfirmedAt).getTime();
    if (Number.isFinite(firstMs)) confirmations.push(new Date(firstMs).toISOString());
    if (Number.isFinite(lastMs) && lastMs > firstMs) confirmations.push(new Date(lastMs).toISOString());
  }

  return { confirmations, notThereEvents };
}

/**
 * Reconstructs the exact set of visible sightings (active or unconfirmed) at a
 * given historical timestamp using the same 4 h / 12 h / "Not there" lifecycle
 * rules as the live map.
 */
export function sightingsAtTime(history: readonly HistoricalSighting[], atMs: number): HistorySnapshotSighting[] {
  const out: HistorySnapshotSighting[] = [];

  for (const item of history) {
    let lastConfirmedMs = Number.NEGATIVE_INFINITY;
    let confirmationCount = 0;

    if (item.confirmations.length > 0) {
      for (const iso of item.confirmations) {
        const t = new Date(iso).getTime();
        if (t <= atMs) {
          confirmationCount++;
          if (t > lastConfirmedMs) lastConfirmedMs = t;
        }
      }
    } else {
      const firstMs = new Date(item.firstReportedAt).getTime();
      const lastMs = new Date(item.lastConfirmedAt).getTime();
      if (firstMs <= atMs) {
        confirmationCount = 1;
        lastConfirmedMs = firstMs;
        if (lastMs > firstMs && lastMs <= atMs) {
          confirmationCount = 2;
          lastConfirmedMs = lastMs;
        }
      }
    }

    if (confirmationCount === 0 || !Number.isFinite(lastConfirmedMs)) continue;

    let notThereVotes = 0;
    for (const iso of item.notThereEvents) {
      const t = new Date(iso).getTime();
      if (t > lastConfirmedMs && t <= atMs) notThereVotes++;
    }

    const lastConfirmedIso = new Date(lastConfirmedMs).toISOString();
    const state = sightingState(lastConfirmedIso, atMs, notThereVotes);
    if (state === "gone") continue;

    out.push({
      id: item.id,
      lat: item.lat,
      lng: item.lng,
      label: item.label,
      road: item.road,
      direction: item.direction,
      lowConfidence: item.lowConfidence,
      firstReportedAt: item.firstReportedAt,
      lastConfirmedAt: lastConfirmedIso,
      confirmationCount,
      notThereVotes,
      sourceLink: item.sourceLink,
      images: item.images ?? [],
      state,
    });
  }

  out.sort((a, b) => new Date(b.lastConfirmedAt).getTime() - new Date(a.lastConfirmedAt).getTime());
  return out;
}

/**
 * Samples the window into evenly spaced buckets so the timeline can show when
 * sightings were active across the selected date range.
 */
export function buildActivityBuckets(
  history: readonly HistoricalSighting[],
  startMs: number,
  endMs: number,
  bucketCount = 48,
): ActivitySummary {
  const count = Math.max(1, bucketCount);
  const span = Math.max(0, endMs - startMs);
  const buckets: ActivityBucket[] = [];
  let maxTotal = 0;
  let peak: ActivityBucket | null = null;

  for (let i = 0; i < count; i++) {
    const ratio = count === 1 ? 1 : i / (count - 1);
    const atMs = Math.round(startMs + span * ratio);
    const snapshot = sightingsAtTime(history, atMs);
    let active = 0;
    for (const s of snapshot) {
      if (s.state === "active") active++;
    }
    const total = snapshot.length;
    const bucket: ActivityBucket = { atMs, active, unconfirmed: total - active, total };
    buckets.push(bucket);

    if (total > maxTotal) {
      maxTotal = total;
      peak = bucket;
    } else if (
      total > 0 &&
      total === maxTotal &&
      peak &&
      (active > peak.active || (active === peak.active && atMs > peak.atMs))
    ) {
      peak = bucket;
    }
  }

  return { buckets, maxTotal, peak };
}

const datePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const wallClockPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function partsMap(parts: Intl.DateTimeFormatPart[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

/** Formats an epoch timestamp as a YYYY-MM-DD calendar date in Alberta time. */
export function albertaDateString(ms: number): string {
  const parts = partsMap(datePartsFormatter.formatToParts(new Date(ms)));
  const y = String(parts.year).padStart(4, "0");
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

/** Adds `deltaDays` calendar days to a YYYY-MM-DD date string. */
export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = String(shifted.getUTCFullYear()).padStart(4, "0");
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns the UTC epoch ms corresponding to 00:00:00 in America/Edmonton on the
 * given YYYY-MM-DD calendar date, handling MST/MDT transitions accurately.
 */
export function albertaStartOfDayMs(dateStr: string): number {
  const [year, month, day] = dateStr.split("-").map(Number);
  const targetWallUtc = Date.UTC(year, month - 1, day, 0, 0, 0);

  let guess = targetWallUtc;
  for (let pass = 0; pass < 2; pass++) {
    const p = partsMap(wallClockPartsFormatter.formatToParts(new Date(guess)));
    const hour = p.hour === 24 ? 0 : p.hour;
    const seenWallUtc = Date.UTC(p.year, p.month - 1, p.day, hour, p.minute, p.second);
    const diff = seenWallUtc - targetWallUtc;
    if (diff === 0) break;
    guess -= diff;
  }
  return guess;
}

export function clampDateToMax(dateStr: string, maxDateStr: string): string {
  if (dateStr > maxDateStr) return maxDateStr;
  return dateStr;
}

/**
 * Computes the slider window `[startMs, endMs]` and discrete step count for a
 * chosen range ending on `endDate` (clamped so it never extends into the future).
 */
export function computeHistoryWindow(range: HistoryRangeKey, endDate: string, nowMs: number): HistoryWindow {
  const cfg = rangeConfig(range);
  const today = albertaDateString(nowMs);
  const validEnd = isValidDateString(endDate) ? endDate : today;
  const clampedEndDate = clampDateToMax(validEnd, today);
  const startDate = shiftDateString(clampedEndDate, -(cfg.days - 1));
  const startMs = albertaStartOfDayMs(startDate);
  const nextDayStartMs = albertaStartOfDayMs(shiftDateString(clampedEndDate, 1));
  const endMs = clampedEndDate === today ? Math.max(startMs, nowMs) : nextDayStartMs - 60_000;
  const stepMs = cfg.stepMinutes * 60_000;
  const stepCount = endMs <= startMs ? 0 : Math.ceil((endMs - startMs) / stepMs);

  return {
    range,
    startDate,
    endDate: clampedEndDate,
    startMs,
    endMs,
    stepMs,
    stepCount,
    stepLabel: cfg.stepLabel,
  };
}

export function timestampForStep(window: HistoryWindow, step: number): number {
  if (window.stepCount === 0 || step <= 0) return window.startMs;
  if (step >= window.stepCount) return window.endMs;
  return Math.min(window.endMs, window.startMs + step * window.stepMs);
}

export function stepForTimestamp(window: HistoryWindow, atMs: number): number {
  if (window.stepCount === 0) return 0;
  if (atMs <= window.startMs) return 0;
  if (atMs >= window.endMs) return window.stepCount;
  return Math.min(window.stepCount, Math.max(0, Math.round((atMs - window.startMs) / window.stepMs)));
}

const fullDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

const shortTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

const shortDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
});

const dayAxisFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

const multiDayAxisFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HISTORY_TIME_ZONE,
  month: "short",
  day: "numeric",
});

export function formatAlbertaDateTime(ms: number): string {
  return fullDateTimeFormatter.format(new Date(ms));
}

export function formatAlbertaTime(ms: number): string {
  return shortTimeFormatter.format(new Date(ms));
}

export function formatAlbertaDate(dateOrMs: string | number): string {
  const ms = typeof dateOrMs === "number" ? dateOrMs : albertaStartOfDayMs(dateOrMs) + 12 * 60 * 60 * 1000;
  return shortDateFormatter.format(new Date(ms));
}

export function formatAlbertaAxisTick(ms: number, range: HistoryRangeKey): string {
  return range === "1d" ? dayAxisFormatter.format(new Date(ms)) : multiDayAxisFormatter.format(new Date(ms));
}

/** Formats how long before the selected snapshot time a sighting was confirmed. */
export function timeBeforeSnapshot(date: string | Date, atMs: number): string {
  const minutes = Math.max(0, Math.floor((atMs - new Date(date).getTime()) / 60_000));
  if (minutes < 1) return "just then";
  if (minutes < 60) return `${minutes} min earlier`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min earlier` : `${hours} h earlier`;
}

/** The heat map always covers the last 30 days. */
export const HEATMAP_RANGE: HistoryRangeKey = "30d";

/** Sightings closer than this are merged into one hotspot in the busiest-spots list. */
export const HOTSPOT_RADIUS_M = 1500;

export type HeatPoint = {
  id: string;
  lat: number;
  lng: number;
  /** Reports (first sighting plus confirmations) made inside the window. */
  weight: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  lastReportedAt: string;
};

export type Hotspot = {
  lat: number;
  lng: number;
  /** Total reports across every sighting merged into this spot. */
  reports: number;
  /** How many separate sightings were merged into this spot. */
  sightings: number;
  label: string | null;
  road: string | null;
  direction: string | null;
  lastReportedAt: string;
};

/**
 * One weighted point per sighting, counting only the reports made inside
 * `[startMs, endMs]`. Sightings with no report in the window are left out.
 */
export function buildHeatPoints(history: readonly HistoricalSighting[], startMs: number, endMs: number): HeatPoint[] {
  const out: HeatPoint[] = [];
  for (const item of history) {
    const times =
      item.confirmations.length > 0
        ? item.confirmations.map((iso) => new Date(iso).getTime())
        : [new Date(item.firstReportedAt).getTime()];
    let weight = 0;
    let lastMs = Number.NEGATIVE_INFINITY;
    for (const t of times) {
      if (!Number.isFinite(t) || t < startMs || t > endMs) continue;
      weight++;
      if (t > lastMs) lastMs = t;
    }
    if (weight === 0) continue;
    out.push({
      id: item.id,
      lat: item.lat,
      lng: item.lng,
      weight,
      label: item.label,
      road: item.road,
      direction: item.direction,
      lastReportedAt: new Date(lastMs).toISOString(),
    });
  }
  return out;
}

/**
 * Groups nearby heat points into hotspots (heaviest first) and returns the
 * busiest ones. Each hotspot takes its name and position from its heaviest
 * sighting, so the list matches the hottest spot on the map.
 */
export function rankHotspots(points: readonly HeatPoint[], radiusM = HOTSPOT_RADIUS_M, limit = 10): Hotspot[] {
  const sorted = [...points].sort((a, b) => b.weight - a.weight || b.lastReportedAt.localeCompare(a.lastReportedAt));
  const spots: Hotspot[] = [];
  for (const p of sorted) {
    const near = spots.find((s) => distanceMeters(s, p) <= radiusM);
    if (near) {
      near.reports += p.weight;
      near.sightings++;
      if (p.lastReportedAt > near.lastReportedAt) near.lastReportedAt = p.lastReportedAt;
      continue;
    }
    spots.push({
      lat: p.lat,
      lng: p.lng,
      reports: p.weight,
      sightings: 1,
      label: p.label,
      road: p.road,
      direction: p.direction,
      lastReportedAt: p.lastReportedAt,
    });
  }
  spots.sort((a, b) => b.reports - a.reports || b.lastReportedAt.localeCompare(a.lastReportedAt));
  return spots.slice(0, Math.max(0, limit));
}
