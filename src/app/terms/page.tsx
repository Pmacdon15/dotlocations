import { buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { buildPageMetadata } from "@/lib/site";

/**
 * Reads nothing from the request, so the whole page is prerendered (○ Static).
 * The build fails if anything above it (the root layout: Clerk provider,
 * header, banners) starts reading request data, which would cost every page
 * its static shell. Fix the layout, not this line.
 */
export const ensureStatic = "navigation";

export const metadata = buildPageMetadata({
  title: "Terms of Service",
  description:
    "Terms of Service for AB DOT Watch (abdotwatch.com): anonymous community DOT & CVSE sighting reports, safe driving guidelines, and fair use.",
  path: "/terms",
});

const breadcrumbJsonLd = serializeJsonLd(
  buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Terms of Service", path: "/terms" },
  ]),
);

export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-6 text-sm leading-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <h1 className="text-2xl font-semibold tracking-tight">Terms of Service</h1>
      <p className="text-slate-500 dark:text-slate-400">Last updated December 9, 2026</p>

      <h2 className="text-lg font-semibold">Anonymous reporting</h2>
      <p>
        Anyone can report or confirm a sighting, signed in or not, and every feature works without an account.{" "}
        <strong>Reports are anonymous:</strong> the map never shows who reported a sighting, and signing in does not
        change that.
      </p>

      <h2 className="text-lg font-semibold">What the map is</h2>
      <p>
        Alberta DOT Locations shows community reports and public posts from Facebook groups, Reddit, X, Instagram,
        Threads, Bluesky, and TikTok about where DOT / CVSE checks have been seen. It is not affiliated with Alberta
        Transportation, CVSE or any police service. Reports can be wrong, late or out of date. Pins grey out after 4
        hours without a new report and disappear after 12 hours. Anyone can mark a pin &ldquo;Not there&rdquo; (greys it
        out) or &ldquo;Still there&rdquo; (turns it red again).
      </p>

      <h2 className="text-lg font-semibold">Use it safely and lawfully</h2>
      <p>
        Don&apos;t use the app while driving; have a passenger do it or pull over safely. This app is not a reason to
        skip an inspection, a scale or any traffic law. You are responsible for how you drive and for following the law.
      </p>

      <h2 className="text-lg font-semibold">Fair use</h2>
      <p>
        Only report what you actually saw. Don&apos;t post false, abusive or personal information in notes. Reports are
        rate-limited, and we may remove reports or block abuse.
      </p>

      <h2 className="text-lg font-semibold">No warranty</h2>
      <p>The service is provided as is, without any warranty. We are not liable for decisions made based on the map.</p>
    </main>
  );
}
