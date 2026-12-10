import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SightingsExplorer } from "@/components/sightings-explorer";
import { ExplorerSkeleton } from "@/components/skeletons";
import { getVisibleSightings } from "@/dal/sightings";
import { withFallback } from "@/lib/fallback";
import { buildHomeJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { HOME_FAQS, SITE_DESCRIPTION, SITE_TITLE } from "@/lib/site";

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

export default function HomePage() {
  const sightings = loadSightings();

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: homeJsonLd }} />

      <h1 className="text-2xl font-semibold tracking-tight">DOT sightings across Alberta</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Red pins were reported or confirmed in the last 4 hours. Grey pins haven&apos;t been confirmed for 4–12 hours.
        After 12 hours they disappear. If a spot is gone, tap &ldquo;Not there&rdquo; to grey it out; &ldquo;Still
        there&rdquo; turns it red again. To report one, tap &ldquo;Report a sighting near me&rdquo; or just tap the map,
        then drag the pin to the exact spot — no account or location sharing needed.
      </p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        For information only. We don&apos;t condone skipping or avoiding inspection stations or scales. Stop when
        directed, obey all traffic laws, and keep your vehicle compliant.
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

      <section aria-labelledby="faq-heading" className="mt-10 border-t border-slate-200 pt-6 dark:border-slate-800">
        <h2 id="faq-heading" className="text-lg font-semibold tracking-tight">
          About AB DOT Watch &amp; FAQ
        </h2>
        <dl className="mt-4 space-y-4 text-sm">
          {HOME_FAQS.map((item) => (
            <div key={item.question}>
              <dt className="font-medium text-slate-900 dark:text-slate-100">{item.question}</dt>
              <dd className="mt-1 leading-6 text-slate-600 dark:text-slate-300">{item.answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
