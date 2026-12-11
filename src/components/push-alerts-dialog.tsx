"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import {
  getPushSubscriptionStatus,
  removePushSubscription,
  savePushSubscription,
  sendTestPush,
} from "@/app/push-actions";
import { authEnabled } from "@/lib/auth-config";
import { isInAlberta } from "@/lib/geo";
import type { LocationSuggestion } from "@/lib/location-search";
import {
  clampPushRadiusKm,
  DEFAULT_PUSH_RADIUS_KM,
  MAX_PUSH_RADIUS_KM,
  MIN_PUSH_RADIUS_KM,
  PUSH_RADII_KM,
  type PushSubscriptionSummary,
  pushEnabled,
  pushPublicKey,
  urlBase64ToUint8Array,
} from "@/lib/push-config";
import type { Draft, FocusSpot } from "./sightings-explorer";
import type { AlertZone } from "./sightings-map";

export type AlertPresetRequest = {
  lat: number;
  lng: number;
  label: string;
  radiusKm: number;
  key: number;
};

type Props = {
  focusSpot: FocusSpot | null;
  userCoords: Draft | null;
  presetRequest: AlertPresetRequest | null;
  onAlertZoneChange: (zone: AlertZone | null) => void;
};

type SupportState = "checking" | "supported" | "ios-install" | "unsupported" | "unconfigured";

function isStandaloneMode(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

function detectSupport(): SupportState {
  if (!pushEnabled) return "unconfigured";
  if (typeof window === "undefined") return "checking";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
    return "supported";
  }
  if (isIosDevice() && !isStandaloneMode()) {
    return "ios-install";
  }
  return "unsupported";
}

async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) {
    return navigator.serviceWorker.ready;
  }
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

export function PushAlertsControl({ focusSpot, userCoords, presetRequest, onAlertZoneChange }: Props) {
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const searchInputId = `${dialogId}-search`;
  const radiusInputId = `${dialogId}-radius`;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [support, setSupport] = useState<SupportState>("checking");
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [savedSub, setSavedSub] = useState<PushSubscriptionSummary | null>(null);
  const [browserEndpoint, setBrowserEndpoint] = useState<string | null>(null);

  const [center, setCenter] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_PUSH_RADIUS_KM);
  const [notifyScales, setNotifyScales] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      const nextSupport = detectSupport();
      if (nextSupport !== "supported") {
        await Promise.resolve();
        if (!cancelled) setSupport(nextSupport);
        return;
      }

      try {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (cancelled) return;
        setSupport("supported");
        setPermission(Notification.permission);
        if (!sub) return;

        setBrowserEndpoint(sub.endpoint);
        const serverSub = await getPushSubscriptionStatus(sub.endpoint);
        if (cancelled || !serverSub?.enabled) return;

        setSavedSub(serverSub);
        setCenter({
          lat: serverSub.lat,
          lng: serverSub.lng,
          label: serverSub.label || `${serverSub.lat.toFixed(3)}, ${serverSub.lng.toFixed(3)}`,
        });
        setRadiusKm(serverSub.radiusKm);
        setNotifyScales(serverSub.notifyScales);
        onAlertZoneChange({ lat: serverSub.lat, lng: serverSub.lng, radiusKm: serverSub.radiusKm });
      } catch {
        if (!cancelled) {
          setSupport(nextSupport);
        }
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [onAlertZoneChange]);

  // Fallback click-outside dismiss for browsers without <dialog closedby="any"> (e.g. Safari).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      searchAbortRef.current?.abort();
    };
  }, []);

  const openDialog = useCallback(
    (prefill?: { lat: number; lng: number; label: string; radiusKm?: number }) => {
      setFeedback(null);
      setSuggestions([]);
      setSearchQuery("");
      const nextSupport = detectSupport();
      setSupport(nextSupport);
      if (nextSupport === "supported") {
        setPermission(Notification.permission);
      }

      if (prefill) {
        setCenter({ lat: prefill.lat, lng: prefill.lng, label: prefill.label });
        if (typeof prefill.radiusKm === "number") {
          setRadiusKm(clampPushRadiusKm(prefill.radiusKm));
        }
      } else if (!center && focusSpot) {
        setCenter({ lat: focusSpot.lat, lng: focusSpot.lng, label: focusSpot.label });
      } else if (!center && userCoords) {
        setCenter({ lat: userCoords.lat, lng: userCoords.lng, label: "Your location" });
      }

      const dialog = dialogRef.current;
      if (dialog && !dialog.open) {
        dialog.showModal();
      }
    },
    [center, focusSpot, userCoords],
  );

  const lastPresetKeyRef = useRef(0);
  useEffect(() => {
    if (!presetRequest || presetRequest.key === lastPresetKeyRef.current) return;
    lastPresetKeyRef.current = presetRequest.key;
    openDialog(presetRequest);
  }, [presetRequest, openDialog]);

  function closeDialog() {
    dialogRef.current?.close();
  }

  function handleSearchChange(value: string) {
    setSearchQuery(value);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      setSuggestions([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    searchTimerRef.current = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      try {
        const params = new URLSearchParams({ q: trimmed });
        const bias = userCoords ?? center;
        if (bias) {
          params.set("lat", bias.lat.toFixed(4));
          params.set("lng", bias.lng.toFixed(4));
        }
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
        const res = await fetch(`/api/locations?${params}`, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { places?: LocationSuggestion[] };
        if (!controller.signal.aborted) {
          setSuggestions(data.places ?? []);
          setSearching(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setSearching(false);
        }
      }
    }, 220);
  }

  function locateCurrentPosition() {
    setFeedback(null);
    if (!navigator.geolocation) {
      setFeedback({ ok: false, text: "Your browser can't share its location. Search for a town or highway instead." });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!isInAlberta(lat, lng)) {
          setFeedback({
            ok: false,
            text: "You appear to be outside Alberta right now. Search for an Alberta town or highway instead.",
          });
          return;
        }
        setCenter({ lat, lng, label: "Your location" });
        setSearchQuery("");
        setSuggestions([]);
      },
      (err) => {
        setLocating(false);
        setFeedback({
          ok: false,
          text:
            err.code === err.PERMISSION_DENIED
              ? "Location permission was denied. Search for an Alberta town or highway instead."
              : "Couldn't read your location right now. Try searching for a town or highway.",
        });
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function handleSave() {
    setFeedback(null);
    if (!center) {
      setFeedback({ ok: false, text: "Choose a town, highway, or your current location first." });
      return;
    }
    if (!pushEnabled) {
      setFeedback({ ok: false, text: "Push notifications aren't configured yet." });
      return;
    }

    startTransition(async () => {
      try {
        const perm = await Notification.requestPermission();
        setPermission(perm);
        if (perm !== "granted") {
          setFeedback({
            ok: false,
            text: "Notification permission is blocked. Allow notifications for this site in your browser settings.",
          });
          return;
        }

        const registration = await ensureServiceWorker();
        let sub = await registration.pushManager.getSubscription();
        if (!sub) {
          sub = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(pushPublicKey),
          });
        }

        const json = sub.toJSON();
        const p256dh = json.keys?.p256dh;
        const auth = json.keys?.auth;
        if (!sub.endpoint || !p256dh || !auth) {
          setFeedback({ ok: false, text: "Your browser didn't return push encryption keys. Please try again." });
          return;
        }

        const res = await savePushSubscription({
          endpoint: sub.endpoint,
          keys: { p256dh, auth },
          lat: center.lat,
          lng: center.lng,
          label: center.label,
          radiusKm: clampPushRadiusKm(radiusKm),
          notifyScales,
        });

        if (!res.ok) {
          setFeedback({ ok: false, text: res.error });
          return;
        }

        setBrowserEndpoint(sub.endpoint);
        setSavedSub(res.data);
        onAlertZoneChange({ lat: res.data.lat, lng: res.data.lng, radiusKm: res.data.radiusKm });
        setFeedback({ ok: true, text: res.message });
      } catch (err) {
        console.error("[push] subscribe failed", err);
        setFeedback({
          ok: false,
          text: "Couldn't enable push alerts on this browser. Make sure notifications are allowed and try again.",
        });
      }
    });
  }

  function handleSendTest() {
    if (!browserEndpoint) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await sendTestPush(browserEndpoint);
      setFeedback({ ok: res.ok, text: res.ok ? res.message : res.error });
    });
  }

  function handleDisable() {
    setFeedback(null);
    startTransition(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        const endpoint = sub?.endpoint ?? browserEndpoint;
        if (sub) {
          await sub.unsubscribe().catch(() => {});
        }
        if (endpoint) {
          const res = await removePushSubscription(endpoint);
          if (!res.ok) {
            setFeedback({ ok: false, text: res.error });
            return;
          }
        }
        setSavedSub(null);
        setBrowserEndpoint(null);
        onAlertZoneChange(null);
        setFeedback({ ok: true, text: "Push alerts turned off for this device." });
      } catch {
        setFeedback({ ok: false, text: "Couldn't turn off alerts right now. Try again in a moment." });
      }
    });
  }

  const isSubscribed = Boolean(savedSub?.enabled && browserEndpoint);
  const dialogExtraAttrs = { closedby: "any" } as Record<string, string>;

  return (
    <>
      <button
        type="button"
        onClick={() => openDialog()}
        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium ${
          isSubscribed
            ? "border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100 dark:hover:bg-amber-950"
            : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
        }`}
      >
        <BellIcon className={`h-4 w-4 ${isSubscribed ? "text-amber-600 dark:text-amber-400" : ""}`} />
        {isSubscribed && savedSub ? `Alerts on · ${savedSub.radiusKm} km` : "Radius alerts"}
      </button>

      <dialog
        ref={dialogRef}
        id={dialogId}
        aria-labelledby={titleId}
        {...dialogExtraAttrs}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h1 id={titleId} className="text-lg font-semibold tracking-tight">
              Push notification radius
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Get a push alert whenever our scans or drivers spot DOT inside your radius.
            </p>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            aria-label="Close push alert settings"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="space-y-4 px-5 py-4 text-sm">
          {support === "unconfigured" ? (
            <p className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Push notifications aren&apos;t switched on for this deployment yet.
            </p>
          ) : support === "ios-install" ? (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
              On iPhone and iPad, tap <strong>Share</strong> → <strong>Add to Home Screen</strong> first, then open AB
              DOT Watch from your Home Screen to turn on push alerts.
            </p>
          ) : support === "unsupported" ? (
            <p className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              This browser doesn&apos;t support Web Push notifications. Try Chrome, Edge, Firefox, or Safari on macOS /
              installed iOS Home Screen.
            </p>
          ) : (
            <>
              {permission === "denied" ? (
                <p
                  role="alert"
                  className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-100"
                >
                  Notifications are blocked for this site in your browser settings. Allow notifications there, then come
                  back and tap Save.
                </p>
              ) : null}

              <div>
                <p className="font-medium">1. Alert center in Alberta</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  We only save this center point and radius so we know which sightings are near you.
                </p>

                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={locateCurrentPosition}
                    disabled={locating}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    {locating ? "Finding you…" : "Use my current location"}
                  </button>
                  {focusSpot && (!center || center.label !== focusSpot.label) ? (
                    <button
                      type="button"
                      onClick={() => setCenter({ lat: focusSpot.lat, lng: focusSpot.lng, label: focusSpot.label })}
                      className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200"
                    >
                      Use {focusSpot.label}
                    </button>
                  ) : null}
                </div>

                <div className="relative mt-2">
                  <label htmlFor={searchInputId} className="sr-only">
                    Search Alberta town, city, or highway
                  </label>
                  <input
                    id={searchInputId}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="Or search an Alberta town or highway…"
                    autoComplete="off"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  {searching ? (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Searching Alberta…</p>
                  ) : suggestions.length > 0 ? (
                    <ul className="mt-1 max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-md border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-950">
                      {suggestions.map((place) => (
                        <li key={place.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setCenter({ lat: place.lat, lng: place.lng, label: place.label });
                              setSearchQuery("");
                              setSuggestions([]);
                            }}
                            className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <span className="block font-medium text-slate-900 dark:text-slate-100">{place.name}</span>
                            {place.subtitle ? (
                              <span className="block text-slate-500 dark:text-slate-400">{place.subtitle}</span>
                            ) : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                {center ? (
                  <p className="mt-2 rounded-md bg-slate-100 px-3 py-1.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    Watching around <strong>{center.label}</strong>{" "}
                    <span className="text-slate-500 dark:text-slate-400">
                      ({center.lat.toFixed(3)}, {center.lng.toFixed(3)})
                    </span>
                  </p>
                ) : null}
              </div>

              <div>
                <div className="flex items-baseline justify-between">
                  <label htmlFor={radiusInputId} className="font-medium">
                    2. Notification radius
                  </label>
                  <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">{radiusKm} km</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Preset alert radii">
                  {PUSH_RADII_KM.map((km) => (
                    <button
                      key={km}
                      type="button"
                      aria-pressed={radiusKm === km}
                      onClick={() => setRadiusKm(km)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        radiusKm === km
                          ? "bg-amber-500 text-slate-950"
                          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      }`}
                    >
                      {km} km
                    </button>
                  ))}
                </div>
                <input
                  id={radiusInputId}
                  type="range"
                  min={MIN_PUSH_RADIUS_KM}
                  max={Math.min(300, MAX_PUSH_RADIUS_KM)}
                  step={5}
                  value={Math.min(300, radiusKm)}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                  className="mt-2.5 w-full accent-amber-500"
                />
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{MIN_PUSH_RADIUS_KM} km</span>
                  <span>300 km</span>
                </div>
              </div>

              <label className="flex items-start gap-2.5 rounded-md border border-slate-200 p-3 dark:border-slate-800">
                <input
                  type="checkbox"
                  checked={notifyScales}
                  onChange={(e) => setNotifyScales(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-amber-500"
                />
                <span className="text-xs">
                  <span className="block font-medium text-slate-900 dark:text-slate-100">
                    Also alert me when a weigh scale opens
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Includes fixed VIS/MIS scales inside your {radiusKm} km radius.
                  </span>
                </span>
              </label>

              {feedback ? (
                <p
                  role="status"
                  className={`rounded-md px-3 py-2 text-xs ${
                    feedback.ok
                      ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
                      : "bg-red-50 text-red-900 dark:bg-red-950/60 dark:text-red-200"
                  }`}
                >
                  {feedback.text}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={pending || !center}
                  onClick={handleSave}
                  className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {pending ? "Saving…" : isSubscribed ? "Save alert settings" : "Enable push alerts"}
                </button>
                {isSubscribed ? (
                  <>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={handleSendTest}
                      className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Send test alert
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={handleDisable}
                      className="ml-auto rounded-md px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      Turn off
                    </button>
                  </>
                ) : null}
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Works anonymously on this device — turn off anytime to delete your subscription immediately.
                {authEnabled ? (
                  <>
                    {" "}
                    Signed in? View and remove your devices on{" "}
                    <Link
                      href="/profile"
                      onClick={closeDialog}
                      className="underline hover:text-slate-900 dark:hover:text-white"
                    >
                      your profile
                    </Link>
                    .
                  </>
                ) : null}
              </p>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        d="M10 2a6 6 0 0 0-6 6c0 1.887-.454 3.665-1.257 5.234a.75.75 0 0 0 .515 1.076 32.91 32.91 0 0 0 3.256.508 3.5 3.5 0 0 0 6.972 0 32.903 32.903 0 0 0 3.256-.508.75.75 0 0 0 .515-1.076A11.448 11.448 0 0 1 16 8a6 6 0 0 0-6-6ZM8.05 14.943a33.54 33.54 0 0 0 3.9 0 2 2 0 0 1-3.9 0Z"
        clipRule="evenodd"
      />
    </svg>
  );
}
