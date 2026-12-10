import Link from "next/link";
import { InstallAppLink } from "@/components/install-app";
import { AuthControls } from "@/components/auth-controls";
import { authEnabled } from "@/lib/auth-config";
import { MAIN_GROUP } from "@/lib/ingest/sources";

/** Remove this (and its use in the root layout) when the site goes live. */
export function NotLiveBanner() {
  return (
    <div
      role="status"
      className="bg-amber-400 px-4 py-2 text-center text-sm font-medium text-amber-950"
    >
      Coming soon! We&apos;re still testing, so pins on the map may not be real yet.
    </div>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b border-slate-200 dark:border-slate-700 bg-slate-900 text-white">
      <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
        <Link href="/" className="font-semibold tracking-tight">
          Alberta DOT Locations
        </Link>
        <nav className="ml-auto flex items-center gap-4 text-sm">
          <Link href="/" className="hover:underline">
            Map
          </Link>
          {/* Profile link hidden for now; /profile still exists. Re-add:
              <Link href="/profile" className="hover:underline">Profile</Link> */}
          {authEnabled ? <AuthControls /> : null}
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
      <div className="mx-auto flex max-w-5xl flex-wrap gap-x-4 gap-y-1 px-4 py-4">
        <span>Reports are anonymous. Not affiliated with Alberta Transportation or CVSE.</span>
        <span>
          Information only. We don&apos;t condone avoiding inspections; drivers are responsible for
          stopping when directed and following all traffic laws.
        </span>
        <a href={MAIN_GROUP.groupUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
          Facebook group
        </a>
        <Link href="/terms" className="hover:underline">
          Terms of Service
        </Link>
        <Link href="/privacy" className="hover:underline">
          Privacy Policy
        </Link>
        <InstallAppLink />
      </div>
    </footer>
  );
}
