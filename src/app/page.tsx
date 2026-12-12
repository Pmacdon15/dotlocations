import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SightingsExplorer } from "@/components/sightings-explorer";
import { ExplorerSkeleton } from "@/components/skeletons";
import { ViewTabs } from "@/components/view-tabs";
import { getScaleReports } from "@/dal/scales";
import { getVisibleSightings } from "@/dal/sightings";
import { withFallback } from "@/lib/fallback";
import { REGIONS, regionPath } from "@/lib/regions";
import { SCALES } from "@/lib/scales";
import { buildHomeJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/site";

/**
 * The page frame (heading, intro, skeletons) must prerender into the static
 * shell; only the Suspense holes below wait for the request. The build fails
 * if the page or the root layout starts reading request data above a hole.
 */
export const ensureStatic = "shell";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

const homeJsonLd = serializeJsonLd(buildHomeJsonLd());

async function loadSightings() {
  await connection();
  // A failed query shows an empty map with a notice instead of crashing the page;
  // reporting still works.
  return withFallback("getVisibleSightings", [], getVisibleSightings);
}

async function loadScaleReports() {
  await connection();
  // Without reports every scale still shows, just with no open/closed status.
  return withFallback("getScaleReports", [], getScaleReports);
}

export default function HomePage() {
  const sightings = loadSightings();
  const scaleReports = loadScaleReports();

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: homeJsonLd }} />

      <h1 className="text-2xl font-semibold tracking-tight">Alberta DOT Locations</h1>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Live map of DOT / CVSE roadside checks and Alberta weigh scales. For information only — we don&apos;t condone
        skipping or avoiding inspection stations or scales. Stop when directed, obey all traffic laws, and keep your
        vehicle compliant.
      </p>

      <ViewTabs active="live" />

      <Suspense fallback={<ExplorerSkeleton />}>
        <SightingsExplorer sightings={sightings} scaleReports={scaleReports} />
      </Suspense>

      <p className="mt-6 text-sm text-slate-600 dark:text-slate-300">
        Square icons are Alberta&apos;s fixed weigh scales: green when someone reported it open in the last 3 hours,
        dark when reported closed, white when nobody has said. Red pins were reported or confirmed in the last 4 hours.
        Grey pins haven&apos;t been confirmed for 4–12 hours. After 12 hours they disappear. If a spot is gone, tap
        &ldquo;Not there&rdquo; to grey it out; &ldquo;Still there&rdquo; turns it red again. To report one, tap
        &ldquo;Report a sighting near me&rdquo; or just tap the map, then drag the pin to the exact spot — no account or
        location sharing needed.
      </p>

      <section
        aria-labelledby="alberta-coverage-heading"
        className="mt-8 border-t border-slate-200 pt-6 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300"
      >
        <h2 id="alberta-coverage-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Alberta DOT, CVSE &amp; weigh scale coverage
        </h2>
        <p className="mt-2 leading-6">
          AB DOT Watch tracks live Alberta DOT locations, Sheriff Highway Patrol Commercial Vehicle Enforcement (CVSE)
          roadside checks, portable scales, and open/closed status across all{" "}
          <Link href="/scales" className="font-medium text-slate-900 underline dark:text-slate-100">
            {SCALES.length} fixed Alberta weigh scales
          </Link>{" "}
          (VIS &amp; MIS). Coverage spans Highway 2 (QE2), Highway 1 (Trans-Canada), Highway 16 (Yellowhead), Highway
          43, and Highway 63. View{" "}
          <Link href="/history" className="font-medium text-slate-900 underline dark:text-slate-100">
            past DOT sighting history
          </Link>{" "}
          or read the{" "}
          <Link href="/faq" className="font-medium text-slate-900 underline dark:text-slate-100">
            FAQ
          </Link>{" "}
          for pin timers and reporting rules.
        </p>

        <nav aria-label="Alberta regions" className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Browse by Alberta region
          </h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {REGIONS.map((region) => (
              <li key={region.slug}>
                <Link
                  href={regionPath(region.slug)}
                  className="inline-flex rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white"
                >
                  {region.name} DOT locations
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </main>
  );
}
