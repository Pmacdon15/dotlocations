"use client";

import { useEffect, useSyncExternalStore } from "react";

/** Chromium's install prompt event (not in the DOM typings yet). */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type InstallMode = "none" | "prompt" | "ios";

const DISMISS_KEY = "dotlocations:install-dismissed";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let dismissed = false;
let installed = false;
let started = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari() {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  // Other iOS browsers (Chrome, Firefox, Edge...) can't add to home screen the same way.
  return iOS && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

/** Wires up the service worker and install events once, on first use in the browser. */
function start() {
  if (started) return;
  started = true;

  try {
    dismissed = localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    // Storage blocked: just show the banner until dismissed this visit.
  }
  installed = isStandalone();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installed = true;
    emit();
  });

  if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What install route this browser offers, ignoring whether the banner was dismissed. */
function availableMode(): InstallMode {
  if (installed) return "none";
  if (deferredPrompt) return "prompt";
  if (isIosSafari()) return "ios";
  return "none";
}

function bannerSnapshot(): InstallMode {
  return dismissed ? "none" : availableMode();
}

function setDismissed(value: boolean) {
  dismissed = value;
  try {
    if (value) localStorage.setItem(DISMISS_KEY, "1");
    else localStorage.removeItem(DISMISS_KEY);
  } catch {}
  emit();
}

async function promptInstall() {
  const event = deferredPrompt;
  if (!event) return;
  deferredPrompt = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "dismissed") setDismissed(true);
  emit();
}

const serverSnapshot = (): InstallMode => "none";

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="inline h-4 w-4 -translate-y-px align-middle">
      <path
        d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Dismissible banner offering to install the app (Android/desktop prompt, or iOS steps). */
export function InstallBanner() {
  const mode = useSyncExternalStore(subscribe, bannerSnapshot, serverSnapshot);

  // Make sure the service worker registers even before any banner shows.
  useEffect(start, []);

  if (mode === "none") return null;

  return (
    // Pinned to the bottom of the viewport so it never pushes the page down when it
    // appears after hydration (that push was the page's whole layout shift).
    <div
      role="region"
      aria-label="Install app"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-700 bg-slate-800 pb-[env(safe-area-inset-bottom)] text-slate-100 shadow-lg"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5 text-sm">
        {/* eslint-disable @next/next/no-img-element -- tiny static icon; next/image adds nothing here */}
        {/* biome-ignore lint/performance/noImgElement: tiny static icon in a client banner; next/image adds nothing here */}
        <img src="/icons/icon-192.png" alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-lg" />
        {/* eslint-enable @next/next/no-img-element */}
        <div className="min-w-0 flex-1">
          <p className="font-medium">Get the DOT Locations app</p>
          {mode === "ios" ? (
            <p className="text-slate-300">
              Tap <ShareIcon /> Share, then <span className="font-medium">Add to Home Screen</span>.
            </p>
          ) : (
            <p className="text-slate-300">Install it for one-tap access to the live map.</p>
          )}
        </div>
        {mode === "prompt" ? (
          <button
            type="button"
            onClick={promptInstall}
            className="shrink-0 rounded-md bg-amber-400 px-3 py-1.5 font-semibold text-slate-900 hover:bg-amber-300"
          >
            Install app
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss"
          className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-700 hover:text-white"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
            <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/** Footer link that brings the banner back after it was dismissed. */
export function InstallAppLink() {
  const mode = useSyncExternalStore(subscribe, availableMode, serverSnapshot);
  if (mode === "none") return null;
  return (
    <button
      type="button"
      onClick={() => {
        setDismissed(false);
      }}
      className="hover:underline"
    >
      Install app
    </button>
  );
}
