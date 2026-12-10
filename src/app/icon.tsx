import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "14px",
          background: "#0f172a",
        }}
      >
        <div
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "9999px",
            background: "rgba(239, 68, 68, 0.3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              width: "18px",
              height: "18px",
              borderRadius: "9999px",
              background: "#ef4444",
              border: "3px solid #ffffff",
            }}
          />
        </div>
      </div>
    ),
    { ...size },
  );
}
