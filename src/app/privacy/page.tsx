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
  title: "Privacy Policy",
  description:
    "How AB DOT Watch handles anonymous Alberta DOT sighting reports, hashed IP rate limiting, optional Clerk accounts, and public social posts.",
  path: "/privacy",
});

const breadcrumbJsonLd = serializeJsonLd(
  buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Privacy Policy", path: "/privacy" },
  ]),
);

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-6 text-sm leading-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <h1 className="text-2xl font-semibold tracking-tight">Privacy Policy</h1>
      <p className="text-slate-500 dark:text-slate-400">Last updated December 9, 2026</p>

      <h2 className="text-lg font-semibold">Reports are anonymous</h2>
      <p>
        When you report or confirm a sighting, other people see only the location, direction, any note you typed, and
        when it was reported. They never see who you are, whether you were signed in, or anything about your device.
      </p>

      <h2 className="text-lg font-semibold">What we store</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>The sighting: its location, direction, optional note and time.</li>
        <li>
          A one-way hash of your IP address, used only to rate-limit reports and stop abuse. We do not store your IP
          address itself.
        </li>
        <li>
          If you are signed in: your account ID is linked to your reports so your profile can show your own stats. This
          is private to you and is never shown on the map.
        </li>
      </ul>

      <h2 className="text-lg font-semibold">Accounts</h2>
      <p>Sign-in is optional and handled by Clerk. We only use your account to show your own stats.</p>

      <h2 className="text-lg font-semibold">Public social posts</h2>
      <p>
        We read public posts from public Facebook groups, Reddit, X, Instagram, Threads, Bluesky, and TikTok to find
        sighting locations. We keep the post ID, link, time, and parsed location. We do not store the author&apos;s name
        or profile.
      </p>

      <h2 className="text-lg font-semibold">Location</h2>
      <p>
        &quot;Report at my location&quot; asks your browser for your position once, only when you tap it, and only the
        reported spot is saved.
      </p>

      <h2 className="text-lg font-semibold">Push notifications (optional)</h2>
      <p>
        If you turn on radius alerts, we store your browser&apos;s Web Push subscription (endpoint and encryption keys),
        your chosen alert center point and radius in Alberta, and whether you opted in to weigh-scale alerts. If you are
        signed in with Clerk, your account ID is also linked so you can view or remove your devices on your profile.
        Turning off alerts or removing a device deletes that subscription immediately.
      </p>

      <h2 className="text-lg font-semibold">Retention</h2>
      <p>
        Sightings disappear from the map after 12 hours. Older records may be kept to remove duplicates and compute
        stats.
      </p>
    </main>
  );
}
