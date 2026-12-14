import { formatAlbertaTime, timeBeforeSnapshot } from "@/lib/history";
import { PLATFORM_LABELS, type SourceLink, type SourcePlatform } from "@/lib/ingest/sources";
import { timeAgo } from "@/lib/lifecycle";
import {
  BLOCK_HOURS,
  BLOCKS_PER_DAY,
  type CurrentScaleStatus,
  currentScaleStatus,
  emptyPattern,
  type LatestScaleReport,
  patternCell,
  patternReportCount,
  type ScalePattern,
  type ScaleReportSummary,
  type UsualStatus,
  usuallyOpenBlocks,
  usualStatusAt,
} from "@/lib/scale-status";
import { SCALES, type Scale } from "@/lib/scales";

/** A scale with its reports, as the map and list show it. */
export type ScaleView = Scale & {
  status: CurrentScaleStatus;
  latest: LatestScaleReport | null;
  pattern: ScalePattern;
  usual: UsualStatus;
  /** Moved by visitors away from the official coordinates. */
  adjusted: boolean;
};

/**
 * Every scale with its status at `now`. Each one shows even when its reports
 * failed to load: just with no status. `latestFor` overrides the newest report
 * (the History tab passes the newest one made before the selected time).
 */
export function buildScaleViews(
  summaries: readonly ScaleReportSummary[],
  now: number,
  latestFor?: (scaleId: string) => LatestScaleReport | null,
): ScaleView[] {
  const reports = new Map(summaries.map((r) => [r.scaleId, r]));
  return SCALES.map((scale) => {
    const r = reports.get(scale.id);
    const pattern = r?.pattern ?? emptyPattern();
    const position = r?.position ?? null;
    const latest = latestFor ? latestFor(scale.id) : (r?.latest ?? null);
    return {
      ...scale,
      lat: position?.lat ?? scale.lat,
      lng: position?.lng ?? scale.lng,
      adjusted: position !== null,
      latest,
      pattern,
      status: currentScaleStatus(latest, now),
      usual: usualStatusAt(pattern, now),
    };
  });
}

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

/** Open and staffed (a VIS, not an unstaffed MIS): outlined in red on the map and list. */
export function isOpenAndStaffed(scale: Pick<ScaleView, "status" | "kind">): boolean {
  return scale.status === "open" && scale.kind === "vis";
}

/** Tailwind classes for a scale's status swatch, with the red outline for open, staffed scales. */
export function scaleDotClass(scale: Pick<ScaleView, "status" | "kind">): string {
  return isOpenAndStaffed(scale) ? "border-red-600 bg-emerald-500" : SCALE_STATUS_STYLES[scale.status].dot;
}

/**
 * "Open · reported 20 min ago via Facebook post", or what reports usually say.
 * With `historical`, `now` is the History tab's selected time, and the line
 * says how long before it the report was made.
 */
export function ScaleStatusLine({
  scale,
  now,
  historical = false,
}: {
  scale: ScaleView;
  now: number;
  historical?: boolean;
}) {
  const style = SCALE_STATUS_STYLES[scale.status];
  const latest = scale.latest;
  const platform = latest && latest.source !== "manual" ? PLATFORM_LABELS[latest.source as SourcePlatform] : null;
  return (
    <span className={style.text}>
      <span className="font-medium">{style.label}</span>
      {scale.status !== "unknown" && latest ? (
        <>
          {" "}
          ·{" "}
          {historical
            ? `reported ${timeBeforeSnapshot(latest.at, now)} (${formatAlbertaTime(new Date(latest.at).getTime())})`
            : `reported ${timeAgo(latest.at, now)}`}
          {latest.sourceLink ? (
            <>
              {" "}
              via{" "}
              <a className="underline" href={latest.sourceLink.href} target="_blank" rel="noopener noreferrer">
                {sourceLinkText(latest.sourceLink)}
              </a>
            </>
          ) : platform ? (
            ` via ${platform}`
          ) : latest.source === "manual" ? (
            " by a visitor on this site"
          ) : null}
        </>
      ) : scale.usual ? (
        ` · usually ${scale.usual.status} around ${historical ? "then" : "now"}`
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

/** A highway truck weigh-scale glyph (semi-truck on a weighbridge) for map markers. */
export function ScaleIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M2 4.7A1.2 1.2 0 0 1 3.2 3.5h9.6A1.2 1.2 0 0 1 14 4.7v6.8h1V6.9c0-.55.45-1 1-1h2.4c.47 0 .91.24 1.16.64l1.86 2.98c.25.4.38.86.38 1.33v1.65c0 .55-.45 1-1 1h-.6a2.65 2.65 0 0 0-5.1 0H9.05a2.65 2.65 0 0 0-5.1 0H3a1 1 0 0 1-1-1V4.7Zm14.5 2.6v2.4h3.15l-1.35-2.16a.5.5 0 0 0-.42-.24H16.5Z"
      />
      <circle cx="6.5" cy="14" r="1.9" />
      <circle cx="17.65" cy="14" r="1.9" />
      <rect x="1.5" y="17.3" width="21" height="2" rx="1" />
      <path d="M12 19.1 8.4 22.8h7.2L12 19.1Z" />
    </svg>
  );
}

/** "Facebook post", or "Facebook group" when only the group the post came from is known. */
export function sourceLinkText(link: SourceLink): string {
  if (link.kind === "post") return `${link.platformLabel} post`;
  return link.platform === "reddit" ? "Reddit" : `${link.platformLabel} group`;
}
