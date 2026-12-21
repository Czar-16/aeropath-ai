import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", borderRadius: 13, border: "2px solid #397b90", color: "#78dcf1", background: "#102731", display: "flex", position: "relative" }}>
      <div style={{ width: 33, height: 5, top: 32, left: 7, transform: "rotate(-54deg)", borderRadius: 8, background: "#78dcf1", position: "absolute" }} />
      <div style={{ width: 25, height: 5, top: 26, left: 27, transform: "rotate(42deg)", borderRadius: 8, background: "#78dcf1", position: "absolute" }} />
      <div style={{ width: 23, height: 5, top: 42, left: 20, borderRadius: 8, background: "#78dcf1", position: "absolute" }} />
    </div>,
    size,
  );
}
