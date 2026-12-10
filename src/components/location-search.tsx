"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Sighting } from "@/dal/sightings";
import type { LocationSuggestion } from "@/lib/location-search";
import { timeAgo } from "@/lib/lifecycle";
import { matchSightings } from "@/lib/nearby";

export type VisibleSighting = Sighting & { state: "active" | "unconfirmed" };

type Props = {
  sightings: VisibleSighting[];
  now: number;
  bias: { lat: number; lng: number } | null;
  locating: boolean;
  onLocateMe: () => void;
  onSelectPlace: (place: LocationSuggestion) => void;
  onSelectSighting: (sighting: VisibleSighting) => void;
};

type Option =
  | { kind: "sighting"; key: string; sighting: VisibleSighting }
  | { kind: "place"; key: string; place: LocationSuggestion };

const DEBOUNCE_MS = 220;

export function LocationSearch({
  sightings,
  now,
  bias,
  locating,
  onLocateMe,
  onSelectPlace,
  onSelectSighting,
}: Props) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<LocationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const matchedSightings = useMemo(() => matchSightings(query, sightings, 3), [query, sightings]);

  const options = useMemo<Option[]>(() => {
    const list: Option[] = [];
    for (const sighting of matchedSightings) {
      list.push({ kind: "sighting", key: `s:${sighting.id}`, sighting });
    }
    for (const place of places) {
      list.push({ kind: "place", key: `p:${place.id}`, place });
    }
    return list;
  }, [matchedSightings, places]);

  // Close dropdown on click outside.
  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  // Clean up any pending timer or request on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  async function fetchPlaces(term: string): Promise<LocationSuggestion[]> {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setDegraded(false);

    try {
      const params = new URLSearchParams({ q: term });
      if (bias) {
        params.set("lat", bias.lat.toFixed(4));
        params.set("lng", bias.lng.toFixed(4));
      }
      const res = await fetch(`/api/locations?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { places?: LocationSuggestion[]; degraded?: boolean };
      if (controller.signal.aborted) return [];
      const next = data.places ?? [];
      setPlaces(next);
      setDegraded(Boolean(data.degraded));
      setSearchedQuery(term);
      setLoading(false);
      return next;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return [];
      setPlaces([]);
      setDegraded(true);
      setSearchedQuery(term);
      setLoading(false);
      return [];
    }
  }

  function handleChange(value: string) {
    setQuery(value);
    setActiveIndex(-1);
    if (timerRef.current) clearTimeout(timerRef.current);

    const trimmed = value.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      setPlaces([]);
      setLoading(false);
      setDegraded(false);
      setSearchedQuery("");
      setOpen(false);
      return;
    }

    setOpen(true);
    setLoading(true);
    timerRef.current = setTimeout(() => {
      void fetchPlaces(trimmed);
    }, DEBOUNCE_MS);
  }

  function pickOption(option: Option) {
    if (timerRef.current) clearTimeout(timerRef.current);
    abortRef.current?.abort();
    setOpen(false);
    setActiveIndex(-1);
    setLoading(false);

    if (option.kind === "sighting") {
      const title = sightingLabel(option.sighting);
      setQuery(title);
      onSelectSighting(option.sighting);
    } else {
      setQuery(option.place.label);
      onSelectPlace(option.place);
    }
  }

  function clearInput() {
    if (timerRef.current) clearTimeout(timerRef.current);
    abortRef.current?.abort();
    setQuery("");
    setPlaces([]);
    setLoading(false);
    setDegraded(false);
    setSearchedQuery("");
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (activeIndex >= 0 && options[activeIndex]) {
      pickOption(options[activeIndex]);
      return;
    }
    if (options.length > 0) {
      pickOption(options[0]);
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(true);
    const fetched = await fetchPlaces(trimmed);
    if (fetched.length > 0) {
      pickOption({ kind: "place", key: `p:${fetched[0].id}`, place: fetched[0] });
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open && query.trim().length >= 2) setOpen(true);
      if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
      }
    }
  }

  const trimmed = query.trim();
  const showDropdown = open && trimmed.length >= 2;
  const activeOptionId =
    activeIndex >= 0 && options[activeIndex] ? `${listboxId}-${activeIndex}` : undefined;

  return (
    <div ref={containerRef} className="mb-3 flex flex-col gap-2 sm:flex-row">
      <form onSubmit={handleSubmit} className="relative flex-1" role="search">
        <label htmlFor={`${listboxId}-input`} className="sr-only">
          Search Alberta locations or DOT sightings
        </label>
        <div className="relative flex items-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
          >
            <path
              fillRule="evenodd"
              d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9Z"
              clipRule="evenodd"
            />
          </svg>
          <input
            ref={inputRef}
            id={`${listboxId}-input`}
            type="text"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            autoComplete="off"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            onFocus={() => {
              if (trimmed.length >= 2) setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search city, highway, or address in Alberta…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {query ? (
            <button
              type="button"
              onClick={clearInput}
              aria-label="Clear search"
              className="absolute right-2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
              </svg>
            </button>
          ) : null}
        </div>

        {showDropdown ? (
          <div
            id={listboxId}
            role="listbox"
            className="absolute left-0 right-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
          >
            {matchedSightings.length > 0 ? (
              <div>
                <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Current DOT sightings
                </p>
                {matchedSightings.map((s, idx) => {
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={`s:${s.id}`}
                      id={`${listboxId}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => pickOption({ kind: "sighting", key: `s:${s.id}`, sighting: s })}
                      className={`flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm ${
                        isHighlighted
                          ? "bg-blue-50 text-slate-950 dark:bg-blue-950/60 dark:text-white"
                          : "text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <span
                        className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                          s.state === "active" ? "bg-red-600" : "bg-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{sightingLabel(s)}</span>
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {s.state === "active" ? "Confirmed" : "Unconfirmed"} ·{" "}
                          {timeAgo(s.lastConfirmedAt, now)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {places.length > 0 ? (
              <div className={matchedSightings.length > 0 ? "mt-1 border-t border-slate-100 pt-1 dark:border-slate-800" : ""}>
                <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Alberta locations
                </p>
                {places.map((place, pIdx) => {
                  const optionIdx = matchedSightings.length + pIdx;
                  const isHighlighted = optionIdx === activeIndex;
                  return (
                    <button
                      key={`p:${place.id}`}
                      id={`${listboxId}-${optionIdx}`}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(optionIdx)}
                      onClick={() => pickOption({ kind: "place", key: `p:${place.id}`, place })}
                      className={`flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm ${
                        isHighlighted
                          ? "bg-blue-50 text-slate-950 dark:bg-blue-950/60 dark:text-white"
                          : "text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                      >
                        <path
                          fillRule="evenodd"
                          d="m9.69 18.933.003.001C9.89 19.02 10 19 10 19s.11.02.308-.066l.002-.001.006-.003.018-.008a5.741 5.741 0 0 0 .281-.14c.186-.096.446-.24.757-.433.62-.384 1.445-.966 2.274-1.765C15.302 14.988 17 12.493 17 9A7 7 0 1 0 3 9c0 3.492 1.698 5.988 3.355 7.584a13.731 13.731 0 0 0 2.273 1.765 11.842 11.842 0 0 0 .976.544l.062.029.018.008.006.003ZM10 11.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{place.name}</span>
                        {place.subtitle ? (
                          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                            {place.subtitle}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {loading ? (
              <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                Searching Alberta…
              </p>
            ) : degraded ? (
              <p className="px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                Location lookup is temporarily busy. Try again in a moment.
              </p>
            ) : options.length === 0 && searchedQuery === trimmed ? (
              <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                No matching locations found in Alberta.
              </p>
            ) : null}
          </div>
        ) : null}
      </form>

      <button
        type="button"
        onClick={onLocateMe}
        disabled={locating}
        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
      >
        <CrosshairIcon className={`h-4 w-4 ${locating ? "animate-pulse text-blue-600" : "text-blue-600 dark:text-blue-400"}`} />
        <span>{locating ? "Finding you…" : "My location"}</span>
      </button>
    </div>
  );
}

export function CrosshairIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="7" />
      <path strokeLinecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
    </svg>
  );
}

function sightingLabel(s: Pick<Sighting, "label" | "road" | "direction">): string {
  return `${s.label || s.road || "Reported location"}${s.direction ? ` · ${s.direction}` : ""}`;
}
