"use client";

import {
  AdvancedMarker,
  APIProvider,
  ColorScheme,
  ControlPosition,
  InfoWindow,
  Map,
  MapControl,
  useMap,
} from "@vis.gl/react-google-maps";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Sighting } from "@/dal/sightings";
import { ALBERTA_OUTLINE } from "@/lib/alberta-outline";
import { ALBERTA_BOUNDS, ALBERTA_CENTER, googleMapsUrl } from "@/lib/geo";
import { notThereText, timeAgo, type SightingState } from "@/lib/lifecycle";
import type { Draft, Moving, Selection } from "./sightings-explorer";

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
/** Advanced markers need a Map ID. DEMO_MAP_ID works for development. */
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

type Props = {
  sightings: (Sighting & { state: SightingState })[];
  now: number;
  draft: Draft | null;
  /** Bumped whenever the map should fly to the draft (e.g. after locating the user). */
  focusKey: number;
  /** A sighting picked from the list: the map flies to it and opens its popup. */
  selected: Selection | null;
  /** Set while a sighting's pin is being moved; the draft pin is then its new spot. */
  moving: Moving | null;
  onPick: (spot: Draft) => void;
  onConfirm: (id: string) => void;
  onNotThere: (id: string) => void;
  onAdjust: (id: string) => void;
  pending: boolean;
};

const MAP_CLASS = "z-0 h-[60vh] min-h-80 w-full overflow-hidden rounded-lg";

function subscribeDark(cb: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function usePrefersDark() {
  return useSyncExternalStore(
    subscribeDark,
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    () => false,
  );
}

const ALBERTA_PATH = ALBERTA_OUTLINE.map(([lat, lng]) => ({ lat, lng }));

/**
 * Draws a subtle outline (with a very faint fill) around Alberta. It is not
 * clickable, so clicks fall through to the map and markers as before.
 */
function AlbertaOutline({ dark }: { dark: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const color = dark ? "#38bdf8" : "#2563eb"; // sky-400 on dark, blue-600 on light
    const polygon = new google.maps.Polygon({
      map,
      paths: ALBERTA_PATH,
      clickable: false,
      strokeColor: color,
      strokeOpacity: dark ? 0.7 : 0.6,
      strokeWeight: 2,
      fillColor: color,
      fillOpacity: 0.04,
      zIndex: 0,
    });
    return () => polygon.setMap(null);
  }, [map, dark]);
  return null;
}

/** Google's live traffic layer (road colours). Not clickable, so markers and map clicks still work. */
function TrafficLayer() {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const layer = new google.maps.TrafficLayer();
    layer.setMap(map);
    return () => layer.setMap(null);
  }, [map]);
  return null;
}

/** A small on-map button to turn the traffic layer on or off. */
function TrafficToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <MapControl position={ControlPosition.TOP_LEFT}>
      <button
        type="button"
        aria-pressed={on}
        onClick={onToggle}
        className="m-2.5 rounded-sm bg-white px-3 py-1.5 text-sm font-medium text-slate-900 shadow-md hover:bg-slate-100"
      >
        Traffic: {on ? "On" : "Off"}
      </button>
    </MapControl>
  );
}

/** Pans and zooms to the draft pin whenever focusKey changes. */
function FlyToDraft({ draft, focusKey }: { draft: Draft | null; focusKey: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !draft || focusKey === 0) return;
    map.panTo(draft);
    if ((map.getZoom() ?? 0) < 14) map.setZoom(14);
    // Only react to explicit focus requests, not to every drag of the pin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusKey]);
  return null;
}

/** Pans and zooms to a sighting whenever one is picked from the list. */
function FlyToSelected({ target }: { target: { lat: number; lng: number; key: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !target) return;
    map.panTo(target);
    if ((map.getZoom() ?? 0) < 13) map.setZoom(13);
    // Only fly on a new pick, not when the sightings list refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, target?.key]);
  return null;
}

export default function SightingsMap({
  sightings,
  now,
  draft,
  focusKey,
  selected,
  moving,
  onPick,
  onConfirm,
  onNotThere,
  onAdjust,
  pending,
}: Props) {
  const dark = usePrefersDark();
  const [openId, setOpenId] = useState<string | null>(null);
  const [traffic, setTraffic] = useState(true);
  // Open the picked sighting's popup (adjusting state during render, not in an effect).
  const [seenKey, setSeenKey] = useState<number | null>(null);
  if (selected && selected.key !== seenKey) {
    setSeenKey(selected.key);
    setOpenId(selected.id);
  }
  const picked = selected ? sightings.find((s) => s.id === selected.id) : undefined;
  const flyTarget = picked && selected ? { lat: picked.lat, lng: picked.lng, key: selected.key } : null;
  const open = sightings.find((s) => s.id === openId) ?? null;

  if (!API_KEY) {
    return (
      <div className={`${MAP_CLASS} flex items-center justify-center bg-slate-200 p-6 text-center text-sm dark:bg-slate-800`}>
        The map isn&apos;t configured yet (missing NEXT_PUBLIC_GOOGLE_MAPS_API_KEY). You can still
        report at your location below.
      </div>
    );
  }

  return (
    <APIProvider apiKey={API_KEY}>
      <Map
        className={MAP_CLASS}
        mapId={MAP_ID}
        defaultCenter={{ lat: ALBERTA_CENTER[0], lng: ALBERTA_CENTER[1] }}
        defaultZoom={6}
        gestureHandling="greedy"
        clickableIcons={false}
        streetViewControl={false}
        mapTypeControl={false}
        colorScheme={dark ? ColorScheme.DARK : ColorScheme.LIGHT}
        restriction={{
          latLngBounds: {
            south: ALBERTA_BOUNDS.south - 2,
            north: ALBERTA_BOUNDS.north + 2,
            west: ALBERTA_BOUNDS.west - 4,
            east: ALBERTA_BOUNDS.east + 4,
          },
        }}
        onClick={(e) => {
          const ll = e.detail.latLng;
          if (!ll) return;
          setOpenId(null);
          onPick({ lat: ll.lat, lng: ll.lng });
        }}
      >
        <AlbertaOutline dark={dark} />
        {traffic ? <TrafficLayer /> : null}
        <TrafficToggle on={traffic} onToggle={() => setTraffic((t) => !t)} />
        <FlyToDraft draft={draft} focusKey={focusKey} />
        <FlyToSelected target={flyTarget} />

        {sightings.map((s) => {
          const active = s.state === "active";
          // While its pin is being moved, the old spot stays faintly visible for reference.
          const beingMoved = moving?.id === s.id;
          return (
            <AdvancedMarker
              key={s.id}
              position={{ lat: s.lat, lng: s.lng }}
              title={s.label || s.road || "Reported location"}
              anchorLeft="-50%"
              anchorTop="-50%"
              onClick={() => setOpenId(s.id)}
            >
              <span
                className={`block rounded-full border-2 ${beingMoved ? "opacity-40" : ""} ${
                  active
                    ? "h-5 w-5 border-red-800 bg-red-600/85"
                    : "h-4 w-4 border-dashed border-slate-500 bg-slate-400/50"
                }`}
              />
            </AdvancedMarker>
          );
        })}

        {open ? (
          <InfoWindow
            position={{ lat: open.lat, lng: open.lng }}
            pixelOffset={[0, -10]}
            onCloseClick={() => setOpenId(null)}
            headerContent={
              <p className="font-semibold text-slate-900">
                {open.label || open.road || "Reported location"}
                {open.direction ? ` · ${open.direction}` : ""}
              </p>
            }
          >
            <div className="space-y-1 text-sm text-slate-900">
              <p>
                {open.state === "active" ? "Confirmed " : "Unconfirmed — last seen "}
                {timeAgo(open.lastConfirmedAt, now)}
              </p>
              <p>
                {open.confirmationCount} report{open.confirmationCount === 1 ? "" : "s"}
                {open.lowConfidence ? " · location approximate" : ""}
                {open.notThereVotes ? ` · ${notThereText(open.notThereVotes)}` : ""}
              </p>
              <p className="flex gap-3 pt-1">
                <a
                  className="text-blue-700 underline"
                  href={googleMapsUrl(open.lat, open.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in Google Maps
                </a>
                {open.facebook ? (
                  <a
                    className="text-blue-700 underline"
                    href={open.facebook.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {open.facebook.kind === "post" ? "Original post" : "Facebook group"}
                  </a>
                ) : null}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onConfirm(open.id)}
                  className="underline disabled:opacity-50"
                >
                  Still there
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onNotThere(open.id)}
                  className="underline disabled:opacity-50"
                >
                  Not there
                </button>
              </p>
              <p>
                <button
                  type="button"
                  onClick={() => {
                    setOpenId(null);
                    onAdjust(open.id);
                  }}
                  className="text-xs text-slate-600 underline"
                >
                  Wrong spot? Adjust location
                </button>
              </p>
            </div>
          </InfoWindow>
        ) : null}

        {draft ? (
          <AdvancedMarker
            position={draft}
            draggable
            zIndex={1000}
            title={moving ? "New location — drag to adjust" : "Your report — drag to adjust"}
            onDragEnd={(e) => {
              const ll = e.latLng;
              if (ll) onPick({ lat: ll.lat(), lng: ll.lng() });
            }}
          >
            <DraftPin />
          </AdvancedMarker>
        ) : null}
      </Map>
    </APIProvider>
  );
}

/** A blue teardrop pin; its tip is the reported spot (default bottom-center anchor). */
function DraftPin() {
  return (
    <svg width="36" height="48" viewBox="0 0 36 48" aria-hidden className="drop-shadow-md cursor-grab">
      <path
        d="M18 47C18 47 34 29.5 34 18A16 16 0 0 0 2 18C2 29.5 18 47 18 47Z"
        fill="#2563eb"
        stroke="#1e3a8a"
        strokeWidth="2"
      />
      <circle cx="18" cy="18" r="6" fill="white" />
    </svg>
  );
}
