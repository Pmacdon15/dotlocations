import { enabledSourcesByPlatform, type MonitoredSourceGroup } from "@/lib/ingest/sources";

const DEFAULT_GROUPS = enabledSourcesByPlatform();

export function MonitoredSources({ groups = DEFAULT_GROUPS }: { groups?: MonitoredSourceGroup[] }) {
  const totalCount = groups.reduce((sum, group) => sum + group.sources.length, 0);
  if (totalCount === 0) return null;

  return (
    <details className="social-sources group mt-2 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <summary className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 group-open:rounded-b-none dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-slate-100">
        <span>Social sources we monitor</span>
        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">({totalCount})</span>
      </summary>
      <div className="border-t border-slate-100 px-3 py-3 dark:border-slate-800">
        <p className="mb-2.5 text-xs text-slate-500 dark:text-slate-400">
          Public groups, subreddits, hashtags, and searches checked automatically for Alberta DOT sightings.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((group) => (
            <div key={group.platform}>
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                {group.platformLabel}
              </p>
              <ul className="mt-1 space-y-1">
                {group.sources.map((source) => (
                  <li key={source.id}>
                    <a
                      href={source.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block py-0.5 text-sm text-blue-700 underline decoration-blue-700/40 underline-offset-2 hover:text-blue-800 hover:decoration-blue-800 dark:text-blue-400 dark:decoration-blue-400/40 dark:hover:text-blue-300"
                    >
                      {source.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
