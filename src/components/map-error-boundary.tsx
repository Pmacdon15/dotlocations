"use client";

import { APILoadingStatus, useApiLoadingStatus } from "@vis.gl/react-google-maps";
import { Component, type ReactNode } from "react";

/** Shown in the map's place when Google Maps fails, so the rest of the page keeps working. */
export function MapUnavailable({ className }: { className: string }) {
  return (
    <div
      role="status"
      className={`${className} flex flex-col items-center justify-center gap-3 bg-slate-200 p-6 text-center text-sm dark:bg-slate-800`}
    >
      <p>Map unavailable, try reloading.</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-slate-700 px-3 py-1.5 text-white hover:bg-slate-600 dark:bg-slate-600 dark:hover:bg-slate-500"
      >
        Reload
      </button>
    </div>
  );
}

type BoundaryProps = { className: string; children: ReactNode };

/**
 * Catches errors thrown while rendering the map and its layers, so a Maps
 * failure shows MapUnavailable instead of taking the whole page to error.tsx.
 * The error is still reported (window "error" event, which Sentry picks up).
 */
export class MapErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (typeof window !== "undefined") window.reportError?.(error);
  }

  render() {
    return this.state.failed ? <MapUnavailable className={this.props.className} /> : this.props.children;
  }
}

/**
 * Renders the map only while the Maps API is usable: if the script fails to
 * load or the key is rejected, shows MapUnavailable instead of a blank box.
 * Must sit inside APIProvider.
 */
export function WhenMapsLoads({ className, children }: BoundaryProps) {
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return <MapUnavailable className={className} />;
  }
  return children;
}
