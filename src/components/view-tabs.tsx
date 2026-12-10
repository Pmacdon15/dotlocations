import Link from "next/link";

export function ViewTabs({ active }: { active: "live" | "history" }) {
  return (
    <nav
      aria-label="Map views"
      className="mt-4 inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-sm dark:border-slate-700 dark:bg-slate-800/80"
    >
      <Link
        href="/"
        aria-current={active === "live" ? "page" : undefined}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          active === "live"
            ? "bg-white text-slate-950 shadow-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:text-white dark:ring-slate-700"
            : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${active === "live" ? "bg-red-600" : "bg-slate-400 dark:bg-slate-500"}`}
        />
        Live map
      </Link>
      <Link
        href="/history"
        aria-current={active === "history" ? "page" : undefined}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          active === "history"
            ? "bg-white text-slate-950 shadow-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:text-white dark:ring-slate-700"
            : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        }`}
      >
        <ClockIcon className="h-3.5 w-3.5" />
        History
      </Link>
    </nav>
  );
}

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      className={className}
    >
      <circle cx="10" cy="10" r="7.5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6v4l2.75 1.75" />
    </svg>
  );
}
