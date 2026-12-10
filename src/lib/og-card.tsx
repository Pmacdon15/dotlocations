import { ImageResponse } from "next/og";
import { ALBERTA_OUTLINE } from "@/lib/alberta-outline";
import { SITE_DOMAIN, SITE_NAME } from "@/lib/site";

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;
export const OG_IMAGE_ALT = "AB DOT Watch — Live Alberta DOT & CVSE Check Locations Map (abdotwatch.com)";

const MAP_W = 260;
const MAP_H = 440;
const PAD = 18;

function project(lat: number, lng: number): [number, number] {
  const x = PAD + ((lng - -120) / 10) * (MAP_W - PAD * 2);
  const y = PAD + ((60 - lat) / 11) * (MAP_H - PAD * 2);
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

const ALBERTA_PATH =
  ALBERTA_OUTLINE.map(([lat, lng], idx) => {
    const [x, y] = project(lat, lng);
    return `${idx === 0 ? "M" : "L"}${x} ${y}`;
  }).join(" ") + " Z";

// Sample visual highway corridor pins (illustrative on social preview card).
const SAMPLE_PINS: ReadonlyArray<{ lat: number; lng: number; active: boolean }> = [
  { lat: 53.5461, lng: -113.4938, active: true }, // Edmonton
  { lat: 52.2681, lng: -113.8112, active: true }, // Red Deer / QE2
  { lat: 51.0447, lng: -114.0719, active: true }, // Calgary
  { lat: 49.6956, lng: -112.8451, active: false }, // Lethbridge
  { lat: 55.1707, lng: -118.7886, active: true }, // Grande Prairie
  { lat: 56.7267, lng: -111.379, active: false }, // Fort McMurray
];

export function renderOgCard() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "56px 72px",
          background: "linear-gradient(135deg, #020617 0%, #0f172a 55%, #1e293b 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "720px",
            height: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "18px",
                height: "18px",
                borderRadius: "9999px",
                background: "#ef4444",
                boxShadow: "0 0 0 6px rgba(239, 68, 68, 0.25)",
              }}
            />
            <span
              style={{
                fontSize: "24px",
                fontWeight: 600,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
                color: "#cbd5e1",
              }}
            >
              {SITE_DOMAIN}
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div
              style={{
                fontSize: "74px",
                fontWeight: 800,
                lineHeight: 1.05,
                letterSpacing: "-0.03em",
                color: "#ffffff",
              }}
            >
              {SITE_NAME}
            </div>
            <div
              style={{
                fontSize: "32px",
                fontWeight: 500,
                lineHeight: 1.35,
                color: "#cbd5e1",
              }}
            >
              Live community map of DOT &amp; CVSE check locations across Alberta highways.
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "row", gap: "14px", flexWrap: "wrap" }}>
            {["Real-Time Pins", "100% Anonymous", "12h Live Lifecycle", "Google Earth KML"].map(
              (badge) => (
                <div
                  key={badge}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    padding: "10px 18px",
                    borderRadius: "9999px",
                    background: "rgba(15, 23, 42, 0.85)",
                    border: "1px solid rgba(148, 163, 184, 0.35)",
                    fontSize: "20px",
                    color: "#e2e8f0",
                  }}
                >
                  {badge}
                </div>
              ),
            )}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "300px",
            height: "480px",
            borderRadius: "24px",
            background: "rgba(15, 23, 42, 0.72)",
            border: "1px solid rgba(148, 163, 184, 0.25)",
          }}
        >
          <svg
            width={MAP_W}
            height={MAP_H}
            viewBox={`0 0 ${MAP_W} ${MAP_H}`}
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d={ALBERTA_PATH}
              fill="rgba(51, 65, 85, 0.45)"
              stroke="#64748b"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {SAMPLE_PINS.map((pin, idx) => {
              const [cx, cy] = project(pin.lat, pin.lng);
              return (
                <g key={idx}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={pin.active ? 14 : 11}
                    fill={pin.active ? "rgba(239, 68, 68, 0.28)" : "rgba(148, 163, 184, 0.24)"}
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={pin.active ? 7 : 6}
                    fill={pin.active ? "#ef4444" : "#94a3b8"}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    ),
    { ...OG_IMAGE_SIZE },
  );
}
