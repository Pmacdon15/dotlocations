"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { use, useState, useTransition } from "react";
import { confirmStillThere, reportSighting, type ActionResult } from "@/app/actions";
import type { Sighting } from "@/dal/sightings";
import { DIRECTIONS, googleMapsUrl, isInAlberta, type Direction } from "@/lib/geo";
import { sightingState, timeAgo } from "@/lib/lifecycle";
import { useNow } from "./use-now";

const SightingsMap = dynamic(() => import("./sightings-map"), {
  ssr: false,
  loading: () => <div className="h-[60vh] min-h-80 w-full animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />,
});

export type Draft = { lat: number; lng: number };

export function SightingsExplorer({ sightings: sightingsPromise }: { sightings: Promise<Sighting[]> }) {
  const all = use(sightingsPromise);
  const now = useNow();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const visible = all
    .map((s) => ({ ...s, state: sightingState(s.lastConfirmedAt, now) }))
    .filter((s) => s.state !== "gone");

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const res = await action();
      setResult(res);
      if (res.ok) {
        setDraft(null);
        router.refresh();
      }
    });
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setResult({ ok: false, error: "Your browser can't share its location." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const spot = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (isInAlberta(spot.lat, spot.lng)) setDraft(spot);
        else setResult({ ok: false, error: "You don't seem to be in Alberta right now." });
      },
      () => setResult({ ok: false, error: "Couldn't get your location." }),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div className="mt-4">
      <SightingsMap
        sightings={visible}
        now={now}
        draft={draft}
        onPick={(spot) => {
          setResult(null);
          if (isInAlberta(spot.lat, spot.lng)) setDraft(spot);
          else setResult({ ok: false, error: "Pick a spot inside Alberta." });
        }}
        onConfirm={(id) => run(() => confirmStillThere(id))}
        pending={pending}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={useMyLocation}
          className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Report at my location
        </button>
        {result ? (
          <p role="status" className={`text-sm ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
            {result.ok ? result.message : result.error}
          </p>
        ) : null}
      </div>

      {draft ? (
        <ReportForm
          draft={draft}
          pending={pending}
          onCancel={() => setDraft(null)}
          onSubmit={(direction, note) =>
            run(() => reportSighting({ ...draft, direction, note: note || null }))
          }
        />
      ) : null}

      <h2 className="mt-6 text-lg font-semibold">Current sightings</h2>
      {visible.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Nothing reported in the last 12 hours.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {visible.map((s) => (
            <li
              key={s.id}
              className={`rounded-lg border bg-white p-3 dark:bg-slate-900 ${
                s.state === "unconfirmed"
                  ? "border-slate-200 opacity-70 dark:border-slate-700"
                  : "border-red-200 dark:border-red-900"
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${
                    s.state === "active" ? "bg-red-600" : "bg-slate-400"
                  }`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {s.label || s.road || "Reported location"}
                    {s.direction ? ` · ${s.direction}` : ""}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {s.state === "active" ? "Confirmed" : "Unconfirmed — last seen"}{" "}
                    {timeAgo(s.lastConfirmedAt, now)} · {s.confirmationCount} report
                    {s.confirmationCount === 1 ? "" : "s"}
                    {s.lowConfidence ? " · location approximate" : ""}
                  </p>
                  {s.postUrl ? (
                    <a
                      href={s.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
                    >
                      View original Facebook post
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <a
                  href={googleMapsUrl(s.lat, s.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 rounded-md bg-blue-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-blue-700"
                >
                  Open in Google Maps
                </a>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => confirmStillThere(s.id))}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  Still there
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportForm({
  draft,
  pending,
  onSubmit,
  onCancel,
}: {
  draft: Draft;
  pending: boolean;
  onSubmit: (direction: Direction | null, note: string) => void;
  onCancel: () => void;
}) {
  const [direction, setDirection] = useState<Direction | "">("");
  const [note, setNote] = useState("");

  return (
    <form
      className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(direction || null, note.trim());
      }}
    >
      <p className="text-sm font-medium">
        Report a sighting at {draft.lat.toFixed(4)}, {draft.lng.toFixed(4)}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Your report is anonymous. If someone already reported this spot, yours restarts its timer.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className="text-sm">
          Direction
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as Direction | "")}
            className="ml-2 rounded bg-transparent border border-slate-300 dark:border-slate-600 px-2 py-1"
          >
            <option value="">Not sure</option>
            {DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-60 flex-1 text-sm">
          <span className="sr-only">Note</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder="Optional: e.g. Hwy 2 SB scales at Leduc"
            className="w-full rounded bg-transparent border border-slate-300 dark:border-slate-600 px-2 py-1"
          />
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {pending ? "Sending…" : "Report sighting"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
          Cancel
        </button>
      </div>
    </form>
  );
}
