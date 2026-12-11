import type { ScaleStatus } from "@/lib/scale-status";
import { SCALE_KIND_LABELS, scaleTitle } from "@/lib/scales";
import { SCALE_STATUS_STYLES, ScaleStatusLine, ScaleUsualHours, type ScaleView } from "./scale-details";

/**
 * The fixed weigh scales under the map: ones with a fresh open/closed report
 * first, the rest folded away. Each can be reported open or closed.
 */
export function ScalesPanel({
  scales,
  now,
  pending,
  onReport,
  onShowOnMap,
  onAdjust,
}: {
  scales: ScaleView[];
  now: number;
  pending: boolean;
  onReport: (id: string, status: ScaleStatus) => void;
  onShowOnMap: (id: string) => void;
  onAdjust: (scale: ScaleView) => void;
}) {
  if (scales.length === 0) return null;
  const order = { open: 0, closed: 1, unknown: 2 } as const;
  const reported = scales
    .filter((s) => s.status !== "unknown")
    .sort((a, b) => order[a.status] - order[b.status] || a.place.localeCompare(b.place));
  const rest = scales.filter((s) => s.status === "unknown").sort((a, b) => a.place.localeCompare(b.place));
  const row = (s: ScaleView) => (
    <ScaleRow
      key={s.id}
      scale={s}
      now={now}
      pending={pending}
      onReport={onReport}
      onShowOnMap={onShowOnMap}
      onAdjust={onAdjust}
    />
  );

  return (
    <section aria-labelledby="scales-heading" className="mt-6">
      <h2 id="scales-heading" className="text-lg font-semibold">
        Weigh scales
      </h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Alberta&apos;s {scales.length} fixed scales from the official station list. Open or closed comes from your
        reports and social posts, and lasts 3 hours.
      </p>
      {reported.length ? (
        <ul className="mt-2 space-y-1.5">{reported.map(row)}</ul>
      ) : (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          No scale reports in the last 3 hours. Passing one? Report it below or tap its icon on the map.
        </p>
      )}
      <details className="group mt-2 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60">
          {reported.length ? `Other scales (${rest.length})` : `All scales (${rest.length})`}
        </summary>
        <ul className="space-y-1.5 p-2">{rest.map(row)}</ul>
      </details>
    </section>
  );
}

function ScaleRow({
  scale,
  now,
  pending,
  onReport,
  onShowOnMap,
  onAdjust,
}: {
  scale: ScaleView;
  now: number;
  pending: boolean;
  onReport: (id: string, status: ScaleStatus) => void;
  onShowOnMap: (id: string) => void;
  onAdjust: (scale: ScaleView) => void;
}) {
  const button =
    "rounded-md border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 dark:hover:bg-slate-800 hover:bg-slate-100";
  return (
    <li className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-1.5 h-3 w-3 shrink-0 rounded-sm border ${SCALE_STATUS_STYLES[scale.status].dot}`}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onShowOnMap(scale.id)}
            title={`Show on the map (${SCALE_KIND_LABELS[scale.kind].toLowerCase()})`}
            className="text-left text-sm font-medium hover:underline focus-visible:underline"
          >
            {scaleTitle(scale)}
          </button>
          <p className="text-xs">
            <ScaleStatusLine scale={scale} now={now} />
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            disabled={pending}
            onClick={() => onReport(scale.id, "open")}
            aria-label={`Report ${scaleTitle(scale)} open`}
            className={`${button} border-emerald-600 text-emerald-800 dark:text-emerald-300`}
          >
            Open
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => onReport(scale.id, "closed")}
            aria-label={`Report ${scaleTitle(scale)} closed`}
            className={`${button} border-slate-300 dark:border-slate-600`}
          >
            Closed
          </button>
        </div>
      </div>
      <details className="ml-5.5 mt-1">
        <summary className="cursor-pointer text-xs text-slate-600 underline dark:text-slate-400">
          {SCALE_KIND_LABELS[scale.kind]} · usual hours
        </summary>
        <div className="mt-1 space-y-1">
          <ScaleUsualHours scale={scale} now={now} />
          <button
            type="button"
            onClick={() => onAdjust(scale)}
            className="text-xs text-slate-600 underline hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            Wrong spot? Adjust location
          </button>
          {scale.adjusted ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Location adjusted by visitors.</p>
          ) : null}
        </div>
      </details>
    </li>
  );
}
