export const metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-6 text-sm leading-6">
      <h1 className="text-2xl font-semibold tracking-tight">Privacy Policy</h1>
      <p className="text-slate-500 dark:text-slate-400">Last updated December 9, 2026</p>

      <h2 className="text-lg font-semibold">Reports are anonymous</h2>
      <p>
        When you report or confirm a sighting, other people see only the location, direction, any
        note you typed, and when it was reported. They never see who you are, whether you were signed
        in, or anything about your device.
      </p>

      <h2 className="text-lg font-semibold">What we store</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>The sighting: its location, direction, optional note and time.</li>
        <li>
          A one-way hash of your IP address, used only to rate-limit reports and stop abuse. We do
          not store your IP address itself.
        </li>
        <li>
          If you are signed in: your account ID is linked to your reports so your profile can show
          your own stats. This is private to you and is never shown on the map.
        </li>
      </ul>

      <h2 className="text-lg font-semibold">Accounts</h2>
      <p>
        Sign-in is optional and handled by Clerk. We only use your account to show your own stats.
      </p>

      <h2 className="text-lg font-semibold">Facebook posts</h2>
      <p>
        We read public posts from public Facebook groups to find sighting locations. We keep the
        post ID, its time and the parsed location. We do not store the author&apos;s name or profile.
      </p>

      <h2 className="text-lg font-semibold">Location</h2>
      <p>
        Sharing your location is optional. Tapping &quot;My location&quot; on the map asks your
        browser for your position only to show where you are and center the map — it stays in your
        browser and is never sent to our servers. &quot;Report a sighting near me&quot; asks once
        when you tap it, and only the spot you submit is saved.
      </p>

      <h2 className="text-lg font-semibold">Retention</h2>
      <p>
        Sightings disappear from the map after 12 hours. Older records may be kept to remove
        duplicates and compute stats.
      </p>
    </main>
  );
}
