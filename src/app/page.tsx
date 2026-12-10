import { Suspense } from "react";
import { connection } from "next/server";
import { SightingsExplorer } from "@/components/sightings-explorer";
import { ExplorerSkeleton } from "@/components/skeletons";
import { getVisibleSightings } from "@/dal/sightings";
import { withFallback } from "@/lib/fallback";

async function loadSightings() {
  await connection();
  // A failed query shows an empty map with a notice instead of crashing the page;
  // reporting still works.
  return withFallback("getVisibleSightings", [], getVisibleSightings);
}

export default function HomePage() {
  const sightings = loadSightings();

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">DOT sightings across Alberta</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Red pins were reported or confirmed in the last 4 hours. Grey pins haven&apos;t been
        confirmed for 4–12 hours. After 12 hours they disappear. If a spot is gone, tap
        &ldquo;Not there&rdquo; to grey it out; &ldquo;Still there&rdquo; turns it red again. To report one, tap
        &ldquo;Report a sighting near me&rdquo; or just tap the map, then drag the pin to the exact spot
        — no account or location sharing needed.
      </p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        For information only. We don&apos;t condone skipping or avoiding inspection stations or
        scales. Stop when directed, obey all traffic laws, and keep your vehicle compliant.
      </p>

      <Suspense fallback={<ExplorerSkeleton />}>
        <SightingsExplorer sightings={sightings} />
      </Suspense>

      <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
        Want every pin in Google&apos;s apps? Load{" "}
        <a className="underline" href="/sightings.kml">
          this live KML feed
        </a>{" "}
        into Google My Maps or Google Earth.
      </p>
    </main>
  );
}
