import { connection } from "next/server";
import { Suspense } from "react";
import { ProfilePushDevices } from "@/components/profile-push-devices";
import { StatsSkeleton } from "@/components/skeletons";
import { getProfile } from "@/dal/profile";
import { authEnabled } from "@/lib/auth-config";
import { withFallback } from "@/lib/fallback";
import { timeAgo } from "@/lib/lifecycle";
import { buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { buildPageMetadata } from "@/lib/site";

/**
 * The page frame (heading, intro, skeletons) must prerender into the static
 * shell; only the Suspense holes below wait for the request. The build fails
 * if the page or the root layout starts reading request data above a hole.
 */
export const ensureStatic = "shell";

export const metadata = buildPageMetadata({
  title: "Profile",
  description:
    "View your private AB DOT Watch reporting stats and push alert devices. Signing in is optional and all sighting reports remain anonymous on the map.",
  path: "/profile",
});

const breadcrumbJsonLd = serializeJsonLd(
  buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Profile", path: "/profile" },
  ]),
);

export default function ProfilePage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from our own constants with JSON.stringify */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <h1 className="text-2xl font-semibold tracking-tight">Your profile</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Signing in is optional. It keeps track of your own reporting stats and your subscribed push alert devices. Other
        people never see who reported a sighting.
      </p>
      <Suspense fallback={<StatsSkeleton />}>
        <ProfileStats />
      </Suspense>
    </main>
  );
}

async function ProfileStats() {
  await connection();
  if (!authEnabled) {
    return <p className="mt-6 text-sm text-slate-600 dark:text-slate-300">Sign-in isn&apos;t switched on yet.</p>;
  }
  const { auth } = await import("@clerk/nextjs/server");
  const { userId } = await auth();
  if (!userId) {
    return (
      <p className="mt-6 text-sm text-slate-600 dark:text-slate-300">
        Sign in (top right) to start building your stats and manage your push alert devices. Reports you made while
        signed out aren&apos;t linked to you.
      </p>
    );
  }

  const profile = await withFallback("getProfile", null, () => getProfile(userId));
  if (!profile.data) {
    return (
      <p role="alert" className="mt-6 text-sm text-slate-600 dark:text-slate-300">
        We couldn&apos;t load your stats right now. Please try again in a few minutes.
      </p>
    );
  }
  const { stats, status, pushDevices } = profile.data;
  const items = [
    { label: "Status", value: status },
    { label: "Reports", value: String(stats.reports) },
    { label: "Days active", value: String(stats.daysActive) },
    { label: "Last report", value: stats.lastReportAt ? timeAgo(stats.lastReportAt) : "—" },
  ];

  return (
    <>
      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.label}
            className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
          >
            <dt className="text-xs text-slate-500 dark:text-slate-400">{item.label}</dt>
            <dd className="mt-1 text-lg font-semibold">{item.value}</dd>
          </div>
        ))}
      </dl>
      <ProfilePushDevices initialDevices={pushDevices} />
    </>
  );
}
