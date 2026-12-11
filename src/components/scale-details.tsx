import { PLATFORM_LABELS, type SourcePlatform } from "@/lib/ingest/sources";
import { timeAgo } from "@/lib/lifecycle";
import {
  BLOCK_HOURS,
  BLOCKS_PER_DAY,
  type CurrentScaleStatus,
  type LatestScaleReport,
  patternCell,
  patternReportCount,
  type ScalePattern,
  type UsualStatus,
  usuallyOpenBlocks,
} from "@/lib/scale-status";
import type { Scale } from "@/lib/scales";

/** A scale with its reports, as the map and list show it. */
export type ScaleView = Scale & {
  status: CurrentScaleStatus;
  latest: LatestScaleReport | null;
  pattern: ScalePattern;
  usual: UsualStatus;
  /** Moved by visitors away from the official coordinates. */
  adjusted: boolean;
};

export const SCALE_STATUS_STYLES: Record<CurrentScaleStatus, { dot: string; text: string; label: string }> = {
  open: {
    dot: "border-emerald-900 bg-emerald-500",
    text: "text-emerald-700 dark:text-emerald-400",
    label: "Open",
  },
  closed: {
    dot: "border-slate-900 bg-slate-700 dark:border-slate-300 dark:bg-slate-500",
    text: "text-slate-700 dark:text-slate-300",
    label: "Closed",
  },
  unknown: {
    dot: "border-slate-500 bg-white dark:bg-slate-200",
    text: "text-slate-500 dark:text-slate-400",
    label: "No recent reports",
  },
};

/** "Open · reported 20 min ago via Facebook post", or what reports usually say. */
export function ScaleStatusLine({ scale, now }: { scale: ScaleView; now: number }) {
  const style = SCALE_STATUS_STYLES[scale.status];
  const latest = scale.latest;
  const platform = latest && latest.source !== "manual" ? PLATFORM_LABELS[latest.source as SourcePlatform] : null;
  return (
    <span className={style.text}>
      <span className="font-medium">{style.label}</span>
      {scale.status !== "unknown" && latest ? (
        <>
          {" "}
          · reported {timeAgo(latest.at, now)}
          {platform && latest.postUrl ? (
            <>
              {" "}
              via{" "}
              <a className="underline" href={latest.postUrl} target="_blank" rel="noopener noreferrer">
                {platform} post
              </a>
            </>
          ) : platform ? (
            ` via ${platform}`
          ) : null}
        </>
      ) : scale.usual ? (
        ` · usually ${scale.usual.status} around now`
      ) : null}
    </span>
  );
}

/** What reports over the last 90 days say about this scale's hours. */
export function ScaleUsualHours({ scale, now }: { scale: ScaleView; now: number }) {
  const total = patternReportCount(scale.pattern);
  if (total === 0) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        No reports yet. Usual hours show up here once people report it open or closed.
      </p>
    );
  }
  const busiest = usuallyOpenBlocks(scale.pattern);
  return (
    <div className="space-y-1">
      <p className="text-xs text-slate-600 dark:text-slate-300">
        {scale.usual
          ? `Usually ${scale.usual.status} at this time (${scale.usual.reports} reports). `
          : "Not enough reports for this time of the week yet. "}
        {busiest.length ? `Most often open: ${busiest.join(", ")}.` : null}
      </p>
      <PatternGrid pattern={scale.pattern} now={now} />
    </div>
  );
}

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"] as const;
/** The start hour of each block, also its stable key. */
const BLOCK_STARTS = Array.from({ length: BLOCKS_PER_DAY }, (_, b) => b * BLOCK_HOURS);
const BLOCK_LABELS: Record<number, string> = { 0: "12a", 6: "6a", 12: "12p", 18: "6p" };
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** A week of 3-hour blocks: green where reports mostly say open, grey where closed. */
function PatternGrid({ pattern, now }: { pattern: ScalePattern; now: number }) {
  const current = patternCell(now);
  const maxOpen = Math.max(1, ...pattern.open);
  return (
    <table className="border-separate border-spacing-0.5 text-[10px] leading-none text-slate-500">
      <caption className="sr-only">
        Open and closed reports over the last 90 days, by weekday and {BLOCK_HOURS}-hour block (Alberta time)
      </caption>
      <thead>
        <tr>
          <th scope="col" />
          {BLOCK_STARTS.map((start) => (
            <th key={start} scope="col" className="w-4 text-left font-normal">
              {BLOCK_LABELS[start] ?? ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {DAY_LETTERS.map((letter, day) => (
          <tr key={DAY_NAMES[day]}>
            <th scope="row" className="pr-1 text-right font-normal">
              <abbr title={DAY_NAMES[day]} className="no-underline">
                {letter}
              </abbr>
            </th>
            {BLOCK_STARTS.map((start) => {
              const cell = day * BLOCKS_PER_DAY + start / BLOCK_HOURS;
              const open = pattern.open[cell] ?? 0;
              const closed = pattern.closed[cell] ?? 0;
              const color =
                open > closed
                  ? "bg-emerald-500"
                  : closed > 0
                    ? "bg-slate-500 dark:bg-slate-400"
                    : "bg-slate-200 dark:bg-slate-700";
              const opacity = open > closed ? 0.35 + 0.65 * (open / maxOpen) : 1;
              return (
                <td
                  key={start}
                  title={`${open} open, ${closed} closed`}
                  className={`h-3 w-4 rounded-sm ${color} ${cell === current ? "outline-2 outline-blue-600" : ""}`}
                  style={{ opacity }}
                >
                  <span className="sr-only">
                    {DAY_NAMES[day]} from {start}:00: {open} open, {closed} closed
                  </span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A small weigh-scale glyph for map markers and the list. */
export function ScaleIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 4v16M7 20h10M5 8h14M5 8l-3 6a3 3 0 0 0 6 0zM19 8l-3 6a3 3 0 0 0 6 0z"
      />
    </svg>
  );
}
