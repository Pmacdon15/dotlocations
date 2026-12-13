/**
 * Scale status, from crowd reports and parsed social posts:
 *
 *   - Right now: the newest report decides, while it is under
 *     STATUS_FRESH_FOR_MS old. After that the status is unknown.
 *   - Usual hours: every report from the last PATTERN_DAYS days counts toward
 *     its weekday and 3-hour block in Alberta time, so a scale that people keep
 *     reporting open on Tuesday mornings shows as "usually open" then.
 */

import type { SourceLink } from "@/lib/ingest/sources";

export const SCALE_STATUSES = ["open", "closed"] as const;
export type ScaleStatus = (typeof SCALE_STATUSES)[number];

export const STATUS_FRESH_FOR_MS = 3 * 60 * 60 * 1000;
export const PATTERN_DAYS = 90;
export const BLOCK_HOURS = 3;
export const BLOCKS_PER_DAY = 24 / BLOCK_HOURS;
export const PATTERN_CELLS = 7 * BLOCKS_PER_DAY;
/** A weekday block needs this many reports before it says "usually". */
export const MIN_PATTERN_REPORTS = 2;

export const ALBERTA_TIME_ZONE = "America/Edmonton";

export type LatestScaleReport = {
  status: ScaleStatus;
  at: string;
  /** "manual" for a tap on the site, else the social platform. */
  source: string;
  /** Where the report was read from (the social post, else its group), like a sighting's link. */
  sourceLink: SourceLink | null;
};

/** Report counts per weekday block: index = weekday (0 = Sunday) * BLOCKS_PER_DAY + block. */
export type ScalePattern = { open: number[]; closed: number[] };

export type ScaleReportSummary = {
  scaleId: string;
  latest: LatestScaleReport | null;
  pattern: ScalePattern;
  /** Where visitors last moved it with "Adjust location"; null at its official spot. */
  position?: { lat: number; lng: number } | null;
};

export type CurrentScaleStatus = ScaleStatus | "unknown";

export function emptyPattern(): ScalePattern {
  return { open: Array(PATTERN_CELLS).fill(0), closed: Array(PATTERN_CELLS).fill(0) };
}

export function currentScaleStatus(latest: LatestScaleReport | null, now: number = Date.now()): CurrentScaleStatus {
  if (!latest) return "unknown";
  const age = now - new Date(latest.at).getTime();
  return age < STATUS_FRESH_FOR_MS ? latest.status : "unknown";
}

const weekdayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: ALBERTA_TIME_ZONE,
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
});
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** The pattern cell a moment falls in, in Alberta time. */
export function patternCell(at: number | string | Date): number {
  const parts = weekdayFormat.formatToParts(new Date(at));
  const day = WEEKDAYS.indexOf(parts.find((p) => p.type === "weekday")?.value as (typeof WEEKDAYS)[number]);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  return Math.max(0, day) * BLOCKS_PER_DAY + Math.floor(hour / BLOCK_HOURS);
}

export type UsualStatus = { status: ScaleStatus; reports: number } | null;

/** What reports usually say in this weekday block, or null with too little data or a tie. */
export function usualStatusAt(pattern: ScalePattern, at: number = Date.now()): UsualStatus {
  const cell = patternCell(at);
  const open = pattern.open[cell] ?? 0;
  const closed = pattern.closed[cell] ?? 0;
  if (open + closed < MIN_PATTERN_REPORTS || open === closed) return null;
  return { status: open > closed ? "open" : "closed", reports: open + closed };
}

/** "Tue 6–9 am", "Fri 9 pm–12 am". */
export function cellLabel(cell: number): string {
  const day = WEEKDAYS[Math.floor(cell / BLOCKS_PER_DAY)];
  const start = (cell % BLOCKS_PER_DAY) * BLOCK_HOURS;
  return `${day} ${hourRange(start, start + BLOCK_HOURS)}`;
}

function hourRange(from: number, to: number): string {
  const h = (n: number) => (n % 12 === 0 ? 12 : n % 12);
  const half = (n: number) => (n % 24 < 12 ? "am" : "pm");
  return half(from) === half(to) ? `${h(from)}–${h(to)} ${half(to)}` : `${h(from)} ${half(from)}–${h(to)} ${half(to)}`;
}

/** The weekday blocks most often reported open (open beating closed), busiest first. */
export function usuallyOpenBlocks(pattern: ScalePattern, limit = 3): string[] {
  return pattern.open
    .map((open, cell) => ({ cell, open, closed: pattern.closed[cell] ?? 0 }))
    .filter((c) => c.open >= MIN_PATTERN_REPORTS && c.open > c.closed)
    .sort((a, b) => b.open - a.open || a.cell - b.cell)
    .slice(0, limit)
    .map((c) => cellLabel(c.cell));
}

export function patternReportCount(pattern: ScalePattern): number {
  return pattern.open.reduce((a, b) => a + b, 0) + pattern.closed.reduce((a, b) => a + b, 0);
}

/** One open/closed report, as the History tab replays it. */
export type HistoricalScaleReport = LatestScaleReport & { scaleId: string };

/**
 * The newest report for each scale made at or before `atMs`, so the History
 * tab can show each scale as it stood at the selected time. Reports from
 * after `atMs` are ignored.
 */
export function latestScaleReportsAt(
  reports: readonly HistoricalScaleReport[],
  atMs: number,
): Map<string, LatestScaleReport> {
  const out = new Map<string, LatestScaleReport>();
  const newestAt = new Map<string, number>();
  for (const r of reports) {
    const at = new Date(r.at).getTime();
    if (!Number.isFinite(at) || at > atMs) continue;
    const prev = newestAt.get(r.scaleId);
    if (prev !== undefined && prev >= at) continue;
    newestAt.set(r.scaleId, at);
    out.set(r.scaleId, { status: r.status, at: r.at, source: r.source, sourceLink: r.sourceLink });
  }
  return out;
}

/**
 * The reports made inside `[startMs, endMs]`, oldest first, so the History tab
 * can mark each one on its timeline. The reports fetched from just before the
 * window (which only decide the status at its start) are left out.
 */
export function scaleReportsInWindow(
  reports: readonly HistoricalScaleReport[],
  startMs: number,
  endMs: number,
): HistoricalScaleReport[] {
  return reports
    .map((r) => ({ r, at: new Date(r.at).getTime() }))
    .filter(({ at }) => Number.isFinite(at) && at >= startMs && at <= endMs)
    .sort((a, b) => a.at - b.at)
    .map(({ r }) => r);
}
