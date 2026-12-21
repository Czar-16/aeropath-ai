import { ImageResponse } from "next/og";
import type { Point3 } from "../src/geometry";
import { planScene } from "../src/studio/plan";
import { routeColor, viewportColors } from "./components/viewport/viewport-model";
import { defaultScene } from "../src/studio/presets";

export const alt = "AeroPath AI navigation studio with computed routes around an obstacle";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const project = ([x, y, z]: Point3) => [181 + x * 25 + y * 13, 263 - y * 17 - z * 28 + x * 5] as const;

function edge(from: Point3, to: Point3, color: string, width: number, key: string) {
  const [x, y] = project(from);
  const [xx, yy] = project(to);
  const length = Math.hypot(xx - x, yy - y);
  return <div key={key} style={{
    position: "absolute", width: length, height: width, top: (y + yy - width) / 2, left: (x + xx - length) / 2,
    borderRadius: width, background: color, transform: `rotate(${Math.atan2(yy - y, xx - x)}rad)`,
  }} />;
}

export default function SocialPreview() {
  const { routes } = planScene(defaultScene);
  const { min, max } = defaultScene.obstacles[0];
  const floor = Array.from({ length: 9 }, (_, i) => edge([-4 + i * 2, -6, 0], [-4 + i * 2, 6, 0], "#223443", 1, `y${i}`));
  const cross = Array.from({ length: 7 }, (_, i) => edge([-4, -6 + i * 2, 0], [12, -6 + i * 2, 0], "#223443", 1, `x${i}`));
  const corners: Point3[] = [
    [min[0], min[1], min[2]], [max[0], min[1], min[2]], [max[0], max[1], min[2]], [min[0], max[1], min[2]],
    [min[0], min[1], max[2]], [max[0], min[1], max[2]], [max[0], max[1], max[2]], [min[0], max[1], max[2]],
  ];
  const box = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#090c12", color: "#f0f4fa", padding: 52, alignItems: "center", gap: 20 }}>
      <div style={{ width: 460, display: "flex", flexDirection: "column", gap: 22, position: "relative" }}>
        <div style={{ display: "flex", color: "#78dcf1", fontSize: 22, fontWeight: 700 }}>3D NAVIGATION STUDIO</div>
        <div style={{ display: "flex", fontSize: 70, letterSpacing: -4, lineHeight: 1, fontWeight: 750 }}>AeroPath AI</div>
        <div style={{ display: "flex", fontSize: 27, color: "#a3aec0", maxWidth: 405, lineHeight: 1.3 }}>Plan, compare, and verify routes through editable spaces.</div>
      </div>
      <div style={{ display: "flex", width: 622, height: 465, position: "relative", borderRadius: 14, border: "1px solid #2b4153", background: "#0e1922", overflow: "hidden" }}>
        {floor}{cross}
        {box.map(([a, b]) => edge(corners[a], corners[b], "#708aa1", 2, `b${a}-${b}`))}
        {[...routes].reverse().map((route) => route.waypoints.slice(1).map((point, index) => edge(
          route.waypoints[index], point, routeColor(route.rank), route.rank === 1 ? 5 : 3, `r${route.id}-${index}`,
        )))}
        {[defaultScene.start, defaultScene.goal].map((point, i) => {
          const [x, y] = project(point);
          return <div key={i} style={{ position: "absolute", width: 15, height: 15, borderRadius: 8, top: y - 6, left: x - 6, background: i ? viewportColors.goal : viewportColors.start, border: "2px solid #0e1922" }} />;
        })}
        <div style={{ position: "absolute", left: 24, top: 21, color: "#a3aec0", fontSize: 17, display: "flex" }}>CENTRAL OBSTACLE</div>
        <div style={{ position: "absolute", left: 24, bottom: 23, color: "#78dcf1", fontSize: 18, display: "flex" }}>{routes.length} validated routes</div>
      </div>
    </div>,
    size,
  );
}
