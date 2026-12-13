import { connection } from "next/server";
import { Suspense } from "react";
import { HistoryExplorer, type InitialHistoryPayload } from "@/components/history-explorer";
import { HistorySkeleton } from "@/components/skeletons";
import { ViewTabs } from "@/components/view-tabs";
import { getHistoricalScaleReports, getHistoricalSightings, getHistoryBounds } from "@/dal/history";
import { getScaleReports } from "@/dal/scales";
import { withFallback } from "@/lib/fallback";
import { albertaDateString, computeHistoryWindow, DEFAULT_HISTORY_RANGE } from "@/lib/history";
import { buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { buildPageMetadata } from "@/lib/site";

/**
 * The page frame (heading, intro, tabs, skeleton) must prerender into the static
 * shell; only the Suspense hole below waits for the request. The build fails
 * if the page or the root layout starts reading request data above a hole.
 */
export const ensureStatic = "shell";

export const metadata = buildPageMetadata({
  title: "Sighting History",
  description:
    "Explore historical Alberta DOT and CVSE check locations by date and time. Scrub through past timelines to see where inspection spots were active across Alberta.",
  path: "/history",
});

const breadcrumbJsonLd = serializeJsonLd(
  buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "History", path: "/history" },
  ]),
);

async function loadInitialHistory(): Promise<InitialHistoryPayload> {
  await connection();

  const nowMs = Date.now();
  const endDate = albertaDateString(nowMs);
  const window = computeHistoryWindow(DEFAULT_HISTORY_RANGE, endDate, nowMs);
  const fromIso = new Date(window.startMs).toISOString();
  const toIso = new Date(Math.ceil(window.endMs / 60_000) * 60_000).toISOString();

  const [sightingsResult, boundsResult, scaleHistoryResult, scaleSummaryResult] = await Promise.all([
    withFallback("getHistoricalSightings", [], () => getHistoricalSightings(fromIso, toIso)),
    withFallback("getHistoryBounds", { earliestAt: null, totalSightings: 0 }, getHistoryBounds),
    withFallback("getHistoricalScaleReports", [], () => getHistoricalScaleReports(fromIso, toIso)),
    // Usual hours and visitor-adjusted positions; without them every scale still shows.
    withFallback("getScaleReports", [], getScaleReports),
  ]);

  return {
    sightings: sightingsResult.data,
    scaleReports: scaleHistoryResult.data,
    scaleSummaries: scaleSummaryResult.data,
    bounds: boundsResult.data,
    range: DEFAULT_HISTORY_RANGE,
    endDate,
    nowMs,
    failed: sightingsResult.failed,
    scalesFailed: scaleHistoryResult.failed,
  };
}

export default function HistoryPage() {
  const data = loadInitialHistory();

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />

      <h1 className="text-2xl font-semibold tracking-tight">DOT sighting history across Alberta</h1>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Scrub through past dates and times to see where DOT checks were active or unconfirmed across Alberta. Times are
        shown in Alberta time (MT).
      </p>

      <ViewTabs active="history" />

      <Suspense fallback={<HistorySkeleton />}>
        <HistoryExplorer data={data} />
      </Suspense>

      <p className="mt-6 text-sm text-slate-600 dark:text-slate-300">
        Historical snapshots replay the same pin rules as the live map: red pins were reported or confirmed within 4
        hours of the selected time, grey pins were 4–12 hours old or marked &ldquo;Not there&rdquo;, and pins disappear
        12 hours after their last confirmation. Square icons are Alberta&apos;s fixed weigh scales: green when someone
        reported it open in the 3 hours before the selected time, dark grey when reported closed, white with no recent
        report.
      </p>
    </main>
  );
}
