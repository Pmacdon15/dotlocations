"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { removeSavedPushDevice } from "@/app/push-actions";
import { timeAgo } from "@/lib/lifecycle";
import type { PushSubscriptionSummary } from "@/lib/push-config";

export function ProfilePushDevices({ initialDevices }: { initialDevices: PushSubscriptionSummary[] }) {
  const [devices, setDevices] = useState(initialDevices);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function remove(id: string) {
    setMessage(null);
    setPendingId(id);
    startTransition(async () => {
      const res = await removeSavedPushDevice(id);
      setPendingId(null);
      if (res.ok) {
        setDevices((prev) => prev.filter((d) => d.id !== id));
        setMessage(res.message);
      } else {
        setMessage(res.error);
      }
    });
  }

  return (
    <section aria-labelledby="push-devices-heading" className="mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="push-devices-heading" className="text-lg font-semibold">
          Push alert devices
        </h2>
        <Link href="/" className="text-xs text-blue-700 underline hover:text-blue-800 dark:text-blue-400">
          Configure alerts on the map
        </Link>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Devices linked to your account receive push alerts whenever a scan or driver reports DOT inside your chosen
        radius.
      </p>

      {message ? (
        <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-300">
          {message}
        </p>
      ) : null}

      {devices.length === 0 ? (
        <p className="mt-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          No alert devices linked yet. Open{" "}
          <Link href="/" className="underline">
            the live map
          </Link>{" "}
          and tap <strong>Radius alerts</strong> to enable push notifications on this device.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {devices.map((device) => (
            <li
              key={device.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="min-w-0">
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  {device.label || `${device.lat.toFixed(3)}, ${device.lng.toFixed(3)}`} ·{" "}
                  <span className="text-amber-700 dark:text-amber-400">{device.radiusKm} km radius</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  DOT sightings{device.notifyScales ? " + weigh scales opening" : ""} ·{" "}
                  {device.lastNotifiedAt ? `Last alert ${timeAgo(device.lastNotifiedAt)}` : "No alerts sent yet"}
                </p>
              </div>
              <button
                type="button"
                disabled={pendingId === device.id}
                onClick={() => remove(device.id)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                {pendingId === device.id ? "Removing…" : "Remove"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
