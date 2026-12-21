import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", borderRadius: 16, border: "3px solid #202a3b", background: "#ffd66b", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg width="43" height="43" viewBox="0 0 48 48" fill="none" stroke="#202a3b" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 35h17a6 6 0 1 0 0-12h-6a6 6 0 1 1 0-12h15" />
        <circle cx="8" cy="35" r="4.5" fill="#a8df8e" />
        <circle cx="38" cy="11" r="4.5" fill="#ff7957" />
      </svg>
    </div>,
    size,
  );
}
