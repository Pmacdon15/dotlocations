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
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Sighting } from "@/dal/sightings";
import { ALBERTA_OUTLINE } from "@/lib/alberta-outline";
import {
  ALBERTA_CENTER,
  MAP_BOUNDS,
  geolocationErrorMessage,
  googleMapsUrl,
  isInMapBounds,
} from "@/lib/geo";
import { notThereText, timeAgo, type SightingState } from "@/lib/lifecycle";
import type { Draft, Moving, Selection, UserLocation } from "./sightings-explorer";

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
/** Advanced markers need a Map ID. DEMO_MAP_ID works for development. */
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
/** Zoom level used when focusing on the user's location (shows nearby highway corridors). */
const USER_FOCUS_ZOOM = 12;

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
  /** Optional client-only user position shown as a blue dot on the map. */
  userLocation: UserLocation | null;
  onUserLocation: (loc: UserLocation | null) => void;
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

/** Subtle blue halo showing the browser's reported GPS accuracy radius. */
function UserAccuracyCircle({ location }: { location: UserLocation }) {
  const map = useMap();
  const radius =
    typeof location.accuracy === "number" &&
    Number.isFinite(location.accuracy) &&
    location.accuracy > 20 &&
    location.accuracy <= 50_000
      ? location.accuracy
      : null;

  useEffect(() => {
    if (!map || radius === null) return;
    const circle = new google.maps.Circle({
      map,
      center: { lat: location.lat, lng: location.lng },
      radius,
      clickable: false,
      strokeColor: "#2563eb",
      strokeOpacity: 0.35,
      strokeWeight: 1,
      fillColor: "#3b82f6",
      fillOpacity: 0.12,
      zIndex: 1,
    });
    return () => circle.setMap(null);
  }, [map, location.lat, location.lng, radius]);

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

function LocateIcon({ active, locating }: { active: boolean; locating: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`h-4 w-4 shrink-0 ${
        locating
          ? "motion-safe:animate-pulse text-blue-600"
          : active
            ? "text-blue-600"
            : "text-slate-700"
      }`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" fill={active ? "currentColor" : "none"} />
      <circle cx="12" cy="12" r="7" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}

/** On-map controls for toggling traffic and optionally locating & focusing on the user. */
function MapToolbar({
  traffic,
  onToggleTraffic,
  located,
  locating,
  locateError,
  onLocate,
  onClearLocation,
  onDismissError,
}: {
  traffic: boolean;
  onToggleTraffic: () => void;
  located: boolean;
  locating: boolean;
  locateError: string | null;
  onLocate: () => void;
  onClearLocation: () => void;
  onDismissError: () => void;
}) {
  return (
    <MapControl position={ControlPosition.TOP_LEFT}>
      <div className="m-2.5 flex flex-col items-start gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={traffic}
            onClick={onToggleTraffic}
            className="rounded-sm bg-white px-3 py-1.5 text-sm font-medium text-slate-900 shadow-md hover:bg-slate-100"
          >
            Traffic: {traffic ? "On" : "Off"}
          </button>

          <div className="flex items-stretch overflow-hidden rounded-sm bg-white shadow-md">
            <button
              type="button"
              disabled={locating}
              onClick={onLocate}
              title={located ? "Re-center on my location" : "Show and focus on my location"}
              aria-label={located ? "Re-center on my location" : "Find and focus on my location"}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-60"
            >
              <LocateIcon active={located} locating={locating} />
              <span>{locating ? "Locating…" : "My location"}</span>
            </button>
            {located ? (
              <button
                type="button"
                onClick={onClearLocation}
                title="Hide my location"
                aria-label="Hide my location"
                className="border-l border-slate-200 px-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5">
                  <path
                    d="M5 5l10 10M15 5L5 15"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            ) : null}
          </div>
        </div>

        {locateError ? (
          <div
            role="status"
            className="flex max-w-xs items-start gap-2 rounded-sm bg-white px-3 py-1.5 text-xs text-slate-900 shadow-md"
          >
            <span className="flex-1">{locateError}</span>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss location notice"
              className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5">
                <path
                  d="M5 5l10 10M15 5L5 15"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        ) : null}
      </div>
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

/** Pans and zooms to the user's location whenever focusKey changes. */
function FlyToUser({ location, focusKey }: { location: UserLocation | null; focusKey: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !location || focusKey === 0) return;
    map.panTo({ lat: location.lat, lng: location.lng });
    if ((map.getZoom() ?? 0) < USER_FOCUS_ZOOM) map.setZoom(USER_FOCUS_ZOOM);
    // Only react to explicit focus requests, not passive location updates.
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
  userLocation,
  onUserLocation,
  onPick,
  onConfirm,
  onNotThere,
  onAdjust,
  pending,
}: Props) {
  const dark = usePrefersDark();
  const [openId, setOpenId] = useState<string | null>(null);
  const [traffic, setTraffic] = useState(true);
  const [locatingUser, setLocatingUser] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [userFocusKey, setUserFocusKey] = useState(0);
  const locateReqRef = useRef(0);

  useEffect(() => {
    return () => {
      locateReqRef.current += 1;
    };
  }, []);

  function locateMe() {
    setLocateError(null);
    if (userLocation) setUserFocusKey((k) => k + 1);
    if (!navigator.geolocation) {
      setLocateError("Your browser can't share its location.");
      return;
    }
    const reqId = ++locateReqRef.current;
    setLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (reqId !== locateReqRef.current) return;
        setLocatingUser(false);
        const spot: UserLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        if (!isInMapBounds(spot.lat, spot.lng)) {
          setLocateError("You appear to be outside the Alberta map area.");
          return;
        }
        onUserLocation(spot);
        setUserFocusKey((k) => k + 1);
      },
      (err) => {
        if (reqId !== locateReqRef.current) return;
        setLocatingUser(false);
        setLocateError(geolocationErrorMessage(err.code));
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 },
    );
  }

  function clearUserLocation() {
    locateReqRef.current += 1;
    setLocatingUser(false);
    setLocateError(null);
    onUserLocation(null);
  }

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
        restriction={{ latLngBounds: MAP_BOUNDS }}
        onClick={(e) => {
          const ll = e.detail.latLng;
          if (!ll) return;
          setOpenId(null);
          onPick({ lat: ll.lat, lng: ll.lng });
        }}
      >
        <AlbertaOutline dark={dark} />
        {traffic ? <TrafficLayer /> : null}
        <MapToolbar
          traffic={traffic}
          onToggleTraffic={() => setTraffic((t) => !t)}
          located={userLocation !== null}
          locating={locatingUser}
          locateError={locateError}
          onLocate={locateMe}
          onClearLocation={clearUserLocation}
          onDismissError={() => setLocateError(null)}
        />
        <FlyToDraft draft={draft} focusKey={focusKey} />
        <FlyToUser location={userLocation} focusKey={userFocusKey} />
        <FlyToSelected target={flyTarget} />

        {userLocation ? (
          <>
            <UserAccuracyCircle location={userLocation} />
            <AdvancedMarker
              position={{ lat: userLocation.lat, lng: userLocation.lng }}
              title="Your location"
              anchorLeft="-50%"
              anchorTop="-50%"
              clickable={false}
              zIndex={500}
            >
              <span
                className="relative flex h-5 w-5 items-center justify-center"
                aria-label="Your location"
              >
                <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-blue-400/75" />
                <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow-md" />
              </span>
            </AdvancedMarker>
          </>
        ) : null}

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
