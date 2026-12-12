import Link from "next/link";
import { googleMapsUrl } from "@/lib/geo";
import { REGIONS, regionPath } from "@/lib/regions";
import { SCALE_KIND_LABELS, SCALES, SCALES_SOURCE_URL, type Scale } from "@/lib/scales";
import { buildBreadcrumbJsonLd, buildScalesJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { buildPageMetadata } from "@/lib/site";

/**
 * Reads nothing from the request, so the whole page is prerendered (○ Static).
 * The build fails if anything above it (the root layout: header, banners)
 * starts reading request data, which would cost every page its static shell.
 */
export const ensureStatic = "navigation";

export const metadata = buildPageMetadata({
  title: "Alberta Weigh Scales & Inspection Stations",
  description:
    "Complete list of all 41 Alberta commercial vehicle weigh scales and inspection stations (VIS & MIS) with highway locations, aliases like Balzac, and live open/closed map links.",
  path: "/scales",
  keywords: [
    "Alberta weigh scales",
    "Alberta weigh scales open",
    "Alberta inspection stations",
    "Alberta VIS locations",
    "Alberta MIS scale sites",
    "Balzac weigh scale",
    "Airdrie VIS",
    "Leduc VIS",
    "Dunmore VIS",
    "Strathmore VIS",
    "Coutts VIS",
    "Alberta DOT scales map",
  ],
});

const breadcrumbJsonLd = serializeJsonLd(
  buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Weigh Scales", path: "/scales" },
  ]),
);

const scalesJsonLd = serializeJsonLd(buildScalesJsonLd());

const staffedStations = SCALES.filter((s) => s.kind === "vis");
const mobileSites = SCALES.filter((s) => s.kind === "mis");

function ScaleCard({ scale }: { scale: Scale }) {
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">{scale.name}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {scale.place}, AB{scale.road ? ` · ${scale.road}` : ""}
            {scale.aliases?.length ? ` · Also known as ${scale.aliases.join(", ")}` : ""}
          </p>
        </div>
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {scale.kind}
        </span>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
        <Link
          href={`/?scale=${scale.id}`}
          className="font-medium text-blue-700 underline-offset-2 hover:underline dark:text-sky-400"
        >
          Check live status on map
        </Link>
        <a
          href={googleMapsUrl(scale.lat, scale.lng)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-slate-600 underline-offset-2 hover:underline dark:text-slate-400"
        >
          Google Maps
        </a>
      </div>
    </li>
  );
}

export default function ScalesPage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-6 text-sm leading-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scalesJsonLd }} />

      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Alberta Weigh Scales &amp; Inspection Stations</h1>
        <p className="text-slate-600 dark:text-slate-300">
          Directory of all {SCALES.length} fixed commercial vehicle weigh scales in Alberta — {staffedStations.length}{" "}
          staffed Vehicle Inspection Stations (VIS) and {mobileSites.length} unstaffed Mobile Inspection Stations (MIS)
          from the{" "}
          <a
            href={SCALES_SOURCE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-900 dark:hover:text-white"
          >
            Government of Alberta station list
          </a>
          . Pick any scale below to view community-reported open/closed status and usual hours on the{" "}
          <Link href="/" className="font-medium text-slate-900 underline dark:text-slate-100">
            live Alberta DOT map
          </Link>
          .
        </p>
      </header>

      <section aria-labelledby="vis-heading" className="space-y-3">
        <div>
          <h2 id="vis-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Staffed Vehicle Inspection Stations (VIS) — {staffedStations.length}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {SCALE_KIND_LABELS.vis}s along Alberta&apos;s primary trucking corridors.
          </p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {staffedStations.map((scale) => (
            <ScaleCard key={scale.id} scale={scale} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="mis-heading" className="space-y-3">
        <div>
          <h2 id="mis-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Unstaffed Mobile Inspection Stations (MIS) — {mobileSites.length}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {SCALE_KIND_LABELS.mis}s opened periodically by Sheriff Highway Patrol / Commercial Vehicle Enforcement.
          </p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {mobileSites.map((scale) => (
            <ScaleCard key={scale.id} scale={scale} />
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="scales-regions-heading"
        className="border-t border-slate-200 pt-6 dark:border-slate-800"
      >
        <h2 id="scales-regions-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Regional Alberta DOT &amp; scale maps
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          <li>
            <Link
              href="/"
              className="inline-flex rounded-full border border-slate-300 bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:border-slate-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              All Alberta DOT Locations
            </Link>
          </li>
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
      </section>
    </main>
  );
}
