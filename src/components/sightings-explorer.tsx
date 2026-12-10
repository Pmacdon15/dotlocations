"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { use, useRef, useState, useTransition } from "react";
import { confirmStillThere, reportNotThere, reportSighting, type ActionResult } from "@/app/actions";
import { adjustSightingLocation } from "@/app/move-actions";
import type { Sighting } from "@/dal/sightings";
import type { Fallible } from "@/lib/fallback";
import { MAIN_GROUP } from "@/lib/ingest/sources";
import { DIRECTIONS, distanceMeters, googleMapsUrl, isInAlberta, type Direction } from "@/lib/geo";
import { MOVE_RULES } from "@/lib/move-rules";
import { notThereText, sightingState, timeAgo } from "@/lib/lifecycle";
import { useNow } from "./use-now";

const SightingsMap = dynamic(() => import("./sightings-map"), {
  ssr: false,
  loading: () => <div className="h-[60vh] min-h-80 w-full animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />,
});

export type Draft = { lat: number; lng: number };
/** Client-only user position shown on the map when the user opts in. */
export type UserLocation = { lat: number; lng: number; accuracy?: number };
/** A sighting picked from the list; `key` changes on every pick so re-picking the same one still flies to it. */
export type Selection = { id: string; key: number };
/** A sighting whose pin is being moved with "Adjust location"; the blue draft pin is its new spot. */
export type Moving = { id: string; name: string; from: Draft };

export function SightingsExplorer({ sightings: sightingsPromise }: { sightings: Promise<Fallible<Sighting[]>> }) {
  const { data: all, failed: loadFailed } = use(sightingsPromise);
  const now = useNow();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [selected, setSelected] = useState<Selection | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const [locating, setLocating] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const visible = all
    .map((s) => ({ ...s, state: sightingState(s.lastConfirmedAt, now, s.notThereVotes) }))
    .filter((s) => s.state !== "gone");

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const res = await action();
      setResult(res);
      if (res.ok) {
        setDraft(null);
        setMoving(null);
        setHint(null);
        router.refresh();
      }
    });
  }

  /** Focuses the map on a sighting from the list and opens its popup. */
  function showOnMap(id: string) {
    setSelected((prev) => ({ id, key: (prev?.key ?? 0) + 1 }));
    scrollToMap();
  }

  function scrollToMap() {
    const el = mapRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /** "Adjust location": puts a draggable pin on the sighting so it can be moved to the right spot. */
  function startAdjust(s: Sighting) {
    setResult(null);
    setSelected(null);
    const from = { lat: s.lat, lng: s.lng };
    setMoving({ id: s.id, name: sightingName(s), from });
    setDraft(from);
    setFocusKey((k) => k + 1);
    setHint("Drag the pin to where it really is, or tap the map there. Then save below.");
    scrollToMap();
  }

  function cancelDraft() {
    setDraft(null);
    setMoving(null);
    setHint(null);
  }

  /**
   * Starts a report: drops a draggable pin at the user's location when they share it.
   * Location is optional — without it they just tap the map.
   */
  function startReport() {
    setResult(null);
    setMoving(null);
    const fallback = (why: string) => {
      setLocating(false);
      setHint(`${why} No problem — tap the map where you saw it, then drag the pin to the exact spot.`);
    };
    if (!navigator.geolocation) return fallback("Your browser can't share its location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const spot = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isInAlberta(spot.lat, spot.lng)) return fallback("You don't seem to be in Alberta right now.");
        setUserLocation({ ...spot, accuracy: pos.coords.accuracy });
        setDraft(spot);
        setFocusKey((k) => k + 1);
        setHint("Pin dropped at your location. Drag it to exactly where you saw them, or tap the map to move it.");
      },
      () => fallback("Couldn't get your location."),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className="mt-4">
      {loadFailed ? (
        <p role="alert" className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          We couldn&apos;t load current sightings right now. You can still report one, and pins will show up
          again once the problem is fixed.
        </p>
      ) : null}
      <div ref={mapRef} className="scroll-mt-4">
        <SightingsMap
          sightings={visible}
          now={now}
          draft={draft}
          focusKey={focusKey}
          selected={selected}
          userLocation={userLocation}
          onUserLocation={setUserLocation}
          onPick={(spot) => {
            setResult(null);
            if (isInAlberta(spot.lat, spot.lng)) {
              setDraft(spot);
              setHint(
                moving
                  ? "Drag the pin to fine-tune the spot, then save below."
                  : "Drag the blue pin to fine-tune the spot, then send your report below.",
              );
            } else setResult({ ok: false, error: "Pick a spot inside Alberta." });
          }}
          moving={moving}
          onConfirm={(id) => run(() => confirmStillThere(id))}
          onNotThere={(id) => run(() => reportNotThere(id))}
          onAdjust={(id) => {
            const s = visible.find((v) => v.id === id);
            if (s) startAdjust(s);
          }}
          pending={pending}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={startReport}
          disabled={locating}
          className="rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
        >
          {locating ? "Finding you…" : "Report a sighting near me"}
        </button>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          or tap anywhere on the map — sharing your location is optional.
        </span>
        {result ? (
          <p role="status" className={`text-sm ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
            {result.ok ? result.message : result.error}
          </p>
        ) : null}
      </div>
      {hint && !result ? (
        <p role="status" className="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
          {hint}
        </p>
      ) : null}

      {draft && moving ? (
        <MoveForm
          moving={moving}
          draft={draft}
          pending={pending}
          onCancel={cancelDraft}
          onSave={() => run(() => adjustSightingLocation({ sightingId: moving.id, ...draft }))}
        />
      ) : draft ? (
        <ReportForm
          draft={draft}
          pending={pending}
          onCancel={cancelDraft}
          onSubmit={(direction, note) =>
            run(() => reportSighting({ ...draft, direction, note: note || null }))
          }
        />
      ) : null}

      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Current sightings</h2>
        <a
          href={MAIN_GROUP.groupUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
        >
          {MAIN_GROUP.name} on Facebook
        </a>
      </div>
      {visible.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {loadFailed ? "Sightings are temporarily unavailable." : "Nothing reported in the last 12 hours."}
        </p>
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
                  <button
                    type="button"
                    onClick={() => showOnMap(s.id)}
                    title="Show on the map"
                    className="text-left font-medium hover:underline focus-visible:underline"
                  >
                    {sightingName(s)}
                  </button>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {s.state === "active" ? "Confirmed" : "Unconfirmed — last seen"}{" "}
                    {timeAgo(s.lastConfirmedAt, now)} · {s.confirmationCount} report
                    {s.confirmationCount === 1 ? "" : "s"}
                    {s.lowConfidence ? " · location approximate" : ""}
                    {s.notThereVotes ? ` · ${notThereText(s.notThereVotes)}` : ""}
                  </p>
                  {s.facebook ? (
                    <a
                      href={s.facebook.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-700 underline hover:text-blue-800 dark:text-blue-400"
                    >
                      {s.facebook.kind === "post" ? "View original Facebook post" : "From the Facebook group"}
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
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => reportNotThere(s.id))}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  Not there
                </button>
              </div>
              <button
                type="button"
                onClick={() => startAdjust(s)}
                className="mt-2 text-xs text-slate-600 underline hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                Wrong spot? Adjust location
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function sightingName(s: Pick<Sighting, "label" | "road" | "direction">): string {
  return `${s.label || s.road || "Reported location"}${s.direction ? ` · ${s.direction}` : ""}`;
}

function MoveForm({
  moving,
  draft,
  pending,
  onSave,
  onCancel,
}: {
  moving: Moving;
  draft: Draft;
  pending: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const km = distanceMeters(moving.from, draft) / 1000;
  const unchanged = km * 1000 < MOVE_RULES.minDistanceM;
  return (
    <form
      className="mt-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <p className="text-sm font-medium">Adjust location: {moving.name}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {unchanged
          ? "Drag the blue pin on the map, or tap where it really is."
          : `New spot is ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} from the old one.`}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Moves are anonymous and logged so mistakes can be undone. This doesn&apos;t restart the timer; use
        &quot;Still there&quot; for that.
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="submit"
          disabled={pending || unchanged}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save new location"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
          Cancel
        </button>
      </div>
    </form>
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
        Not quite right? Drag the blue pin on the map or tap a new spot.
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Your report is anonymous. If someone already reported this spot, yours restarts its timer.
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Reports are for awareness, not for skipping inspections. Always stop when directed.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className="text-sm">
          Direction
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as Direction | "")}
            className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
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
