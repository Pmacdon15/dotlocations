"use client";

import { CircleMarker, MapContainer, Popup, TileLayer, useMapEvents } from "react-leaflet";
import type { Sighting } from "@/dal/sightings";
import { ALBERTA_CENTER, googleMapsUrl } from "@/lib/geo";
import { timeAgo, type SightingState } from "@/lib/lifecycle";
import type { Draft } from "./sightings-explorer";

type Props = {
  sightings: (Sighting & { state: SightingState })[];
  now: number;
  draft: Draft | null;
  onPick: (spot: Draft) => void;
  onConfirm: (id: string) => void;
  pending: boolean;
};

function ClickToPick({ onPick }: { onPick: Props["onPick"] }) {
  useMapEvents({ click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

export default function SightingsMap({ sightings, now, draft, onPick, onConfirm, pending }: Props) {
  return (
    <MapContainer
      center={ALBERTA_CENTER}
      zoom={6}
      scrollWheelZoom
      className="z-0 h-[60vh] min-h-80 w-full rounded-lg"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <ClickToPick onPick={onPick} />

      {sightings.map((s) => {
        const active = s.state === "active";
        return (
          <CircleMarker
            key={s.id}
            center={[s.lat, s.lng]}
            radius={active ? 10 : 8}
            pathOptions={{
              color: active ? "#991b1b" : "#64748b",
              fillColor: active ? "#dc2626" : "#94a3b8",
              fillOpacity: active ? 0.85 : 0.45,
              dashArray: active ? undefined : "4 4",
              weight: 2,
            }}
          >
            <Popup>
              <div className="space-y-1 text-sm text-slate-900">
                <p className="font-semibold">
                  {s.label || s.road || "Reported location"}
                  {s.direction ? ` · ${s.direction}` : ""}
                </p>
                <p>
                  {active ? "Confirmed " : "Unconfirmed — last seen "}
                  {timeAgo(s.lastConfirmedAt, now)}
                </p>
                <p>
                  {s.confirmationCount} report{s.confirmationCount === 1 ? "" : "s"}
                  {s.lowConfidence ? " · location approximate" : ""}
                </p>
                <p className="flex gap-2 pt-1">
                  <a href={googleMapsUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer">
                    Open in Google Maps
                  </a>
                  {s.postUrl ? (
                    <a href={s.postUrl} target="_blank" rel="noopener noreferrer">
                      Original post
                    </a>
                  ) : null}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => onConfirm(s.id)}
                    className="underline disabled:opacity-50"
                  >
                    Still there
                  </button>
                </p>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}

      {draft ? (
        <CircleMarker
          center={[draft.lat, draft.lng]}
          radius={12}
          pathOptions={{ color: "#1d4ed8", fillColor: "#3b82f6", fillOpacity: 0.6, weight: 3 }}
        />
      ) : null}
    </MapContainer>
  );
}
