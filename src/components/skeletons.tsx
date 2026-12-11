export function ExplorerSkeleton() {
  return (
    <div className="mt-4" role="status" aria-busy="true" aria-label="Loading sightings">
      <div className="mb-3 h-10 w-full animate-pulse rounded-md bg-slate-200 dark:bg-slate-800" />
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

export function HistorySkeleton() {
  return (
    <div className="mt-4" role="status" aria-busy="true" aria-label="Loading sighting history">
      <div className="mb-3 h-44 w-full animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
      <div className="h-[60vh] min-h-80 w-full animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
      <h2 className="mt-6 text-lg font-semibold">Sightings at selected time</h2>
      <ul className="mt-2 space-y-2">
        {[0, 1, 2].map((i) => (
          <li key={i} className="h-16 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        ))}
      </ul>
    </div>
  );
}
