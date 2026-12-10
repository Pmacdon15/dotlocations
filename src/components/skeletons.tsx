export function ExplorerSkeleton() {
  return (
    <div className="mt-4" aria-busy="true" aria-label="Loading sightings">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="h-10 flex-1 animate-pulse rounded-md bg-slate-200 dark:bg-slate-800" />
        <div className="h-10 w-32 animate-pulse rounded-md bg-slate-200 dark:bg-slate-800" />
      </div>
      <div className="h-[60vh] min-h-80 w-full animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
      <h2 className="mt-6 text-lg font-semibold">Current sightings</h2>
      <ul className="mt-2 space-y-2">
        {[0, 1, 2].map((i) => (
          <li key={i} className="h-16 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        ))}
      </ul>
    </div>
  );
}

export function StatsSkeleton() {
  return (
    <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-busy="true">
      {["Status", "Reports", "Days active", "Last report"].map((label) => (
        <div key={label} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="mt-1 h-6 w-16 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
        </div>
      ))}
    </dl>
  );
}
