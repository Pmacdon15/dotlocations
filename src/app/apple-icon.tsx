import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "12px",
          background: "linear-gradient(145deg, #020617 0%, #0f172a 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            width: "76px",
            height: "76px",
            borderRadius: "9999px",
            background: "rgba(239, 68, 68, 0.28)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "9999px",
              background: "#ef4444",
              border: "6px solid #ffffff",
            }}
          />
        </div>
        <div style={{ fontSize: "28px", fontWeight: 800, letterSpacing: "0.04em" }}>AB DOT</div>
      </div>
    ),
    { ...size },
  );
}
