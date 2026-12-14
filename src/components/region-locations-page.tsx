import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SightingsExplorer } from "@/components/sightings-explorer";
import { ExplorerSkeleton } from "@/components/skeletons";
import { getScaleReports } from "@/dal/scales";
import { getVisibleSightings } from "@/dal/sightings";
import { withFallback } from "@/lib/fallback";
import { getRegion, nearbyScalesForRegion, REGIONS, type RegionSlug, regionPath } from "@/lib/regions";
import { SCALE_KIND_LABELS } from "@/lib/scales";
import { buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";

async function loadSightings() {
  await connection();
  return withFallback("getVisibleSightings", [], getVisibleSightings);
}

async function loadScaleReports() {
  await connection();
  return withFallback("getScaleReports", [], getScaleReports);
}

export function RegionLocationsPage({ slug }: { slug: RegionSlug }) {
  const region = getRegion(slug);
  const nearbyScales = nearbyScalesForRegion(region);
  const sightings = loadSightings();
  const scaleReports = loadScaleReports();

  const breadcrumbJsonLd = serializeJsonLd(
    buildBreadcrumbJsonLd([
      { name: "Alberta DOT Locations", path: "/" },
      { name: `${region.name} DOT Locations`, path: regionPath(slug) },
    ]),
  );

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />

      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-500 dark:text-slate-400">
        <Link href="/" className="hover:underline">
          Alberta DOT Locations
        </Link>
        <span aria-hidden="true" className="mx-1.5">
          /
        </span>
        <span className="text-slate-700 dark:text-slate-200">{region.name}</span>
      </nav>

      <h1 className="text-2xl font-semibold tracking-tight">{region.h1}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{region.intro}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Key corridors: {region.highways.join(" · ")}. For information only — stop when directed and obey all traffic
        laws.
      </p>

      <div className="mt-4">
        <Suspense fallback={<ExplorerSkeleton view={{ lat: region.lat, lng: region.lng, zoom: region.zoom }} />}>
          <SightingsExplorer
            sightings={sightings}
            scaleReports={scaleReports}
            initialFocus={{
              lat: region.lat,
              lng: region.lng,
              label: region.areaLabel,
              kind: "search",
              zoom: region.zoom,
            }}
          />
        </Suspense>
      </div>

      {nearbyScales.length > 0 ? (
        <section
          aria-labelledby="nearby-scales-heading"
          className="mt-8 border-t border-slate-200 pt-6 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="nearby-scales-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Weigh scales &amp; inspection stations near {region.name}
            </h2>
            <Link href="/" className="text-xs font-medium text-blue-700 hover:underline dark:text-sky-400">
              See all Alberta weigh scales on the live map
            </Link>
          </div>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {nearbyScales.map((scale) => (
              <li
                key={scale.id}
                className="rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="font-medium text-slate-900 dark:text-slate-100">{scale.name}</div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {SCALE_KIND_LABELS[scale.kind]}
                  {scale.road ? ` · ${scale.road}` : ""} · ~{scale.distanceKm} km from {region.name}
                  {scale.aliases?.length ? ` · ${scale.aliases.join(", ")}` : ""}
                </p>
                <Link
                  href={`/?scale=${scale.id}`}
                  className="mt-2 inline-block text-xs font-medium text-blue-700 hover:underline dark:text-sky-400"
                >
                  Open live scale status
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-labelledby="other-regions-heading"
        className="mt-8 border-t border-slate-200 pt-6 dark:border-slate-800"
      >
        <h2 id="other-regions-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Other Alberta DOT location maps
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          <li>
            <Link
              href="/"
              className="inline-flex rounded-full border border-slate-300 bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:border-slate-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Province-wide Alberta map
            </Link>
          </li>
          {REGIONS.filter((r) => r.slug !== slug).map((other) => (
            <li key={other.slug}>
              <Link
                href={regionPath(other.slug)}
                className="inline-flex rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white"
              >
                {other.name} DOT locations
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
