import { buildBreadcrumbJsonLd, buildFaqJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { buildPageMetadata, SITE_FAQS } from "@/lib/site";

/**
 * Reads nothing from the request, so the whole page is prerendered (○ Static).
 * The build fails if anything above it (the root layout: Clerk provider,
 * header, banners) starts reading request data, which would cost every page
 * its static shell. Fix the layout, not this line.
 */
export const ensureStatic = "navigation";

export const metadata = buildPageMetadata({
  title: "FAQ",
  description:
    "Frequently asked questions about AB DOT Watch: pin timers, anonymous Alberta DOT and CVSE sighting reports, live Google Maps KML feed, and highway coverage.",
  path: "/faq",
});

const breadcrumbJsonLd = serializeJsonLd(
  buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "FAQ", path: "/faq" },
  ]),
);

const faqJsonLd = serializeJsonLd(buildFaqJsonLd());

export default function FaqPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-6 text-sm leading-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqJsonLd }} />
      <h1 className="text-2xl font-semibold tracking-tight">About AB DOT Watch &amp; FAQ</h1>
      <dl className="space-y-4 text-sm">
        {SITE_FAQS.map((item) => (
          <div key={item.question}>
            <dt className="font-medium text-slate-900 dark:text-slate-100">{item.question}</dt>
            <dd className="mt-1 leading-6 text-slate-600 dark:text-slate-300">{item.answer}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
