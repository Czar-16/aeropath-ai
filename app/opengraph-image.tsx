import { ImageResponse } from "next/og";
import type { Aabb, Point3 } from "../src/geometry";
import { planScene } from "../src/studio/plan";
import { defaultScene } from "../src/studio/presets";

export const alt = "AeroPath AI miniature landscape with computed routes around a coral building";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const project = ([x, y, z]: Point3) => [284 + (x - y) * 17, 231 + x * 8 + y * 12 - z * 29] as const;
const points = (coordinates: readonly Point3[]) => coordinates.map((point) => project(point).join(",")).join(" ");

function solid(box: Aabb, colors: readonly [string, string, string]) {
  const [x, y, z] = box.min;
  const [xx, yy, zz] = box.max;
  return <g>
    <polygon points={points([[x, yy, z], [xx, yy, z], [xx, yy, zz], [x, yy, zz]])} fill={colors[0]} />
    <polygon points={points([[xx, y, z], [xx, yy, z], [xx, yy, zz], [xx, y, zz]])} fill={colors[1]} />
    <polygon points={points([[x, y, zz], [xx, y, zz], [xx, yy, zz], [x, yy, zz]])} fill={colors[2]} />
  </g>;
}

export default function SocialPreview() {
  const { routes } = planScene(defaultScene);
  const { start, goal, obstacles, bounds } = defaultScene;
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#f8f5eb", color: "#202a3b", padding: "44px 50px", alignItems: "center", gap: 22 }}>
      <div style={{ width: 442, display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", width: 152, justifyContent: "center", padding: "8px 12px", border: "2px solid #202a3b", borderRadius: 13, background: "#ffd66b", fontSize: 22, fontWeight: 700 }}>
          AeroPath AI
        </div>
        <div style={{ display: "flex", fontSize: 65, letterSpacing: -3.8, lineHeight: 1.03, fontWeight: 780 }}>Find your way through any space.</div>
        <div style={{ display: "flex", fontSize: 24, color: "#515b69", maxWidth: 370, lineHeight: 1.35 }}>Build a world and explore real, obstacle-aware routes in 3D.</div>
      </div>
      <div style={{ display: "flex", width: 634, height: 510, flexDirection: "column", justifyContent: "space-between", border: "2px solid #202a3b", borderRadius: 24, background: "#e7ecff", padding: 20 }}>
        <div style={{ display: "flex", fontSize: 18, color: "#3448bd", fontWeight: 720, letterSpacing: 1 }}>CENTRAL OBSTACLE</div>
        <svg width="590" height="424" viewBox="0 0 600 424" aria-hidden="true">
          <ellipse cx="338" cy="353" rx="215" ry="43" fill="#b7c4e4" opacity=".47" />
          {solid({ min: [bounds.min[0], bounds.min[1], -.7], max: [bounds.max[0], bounds.max[1], 0] }, ["#8dbf7d", "#6e9e70", "#c9e8a8"])}
          {[-2, 0, 2, 4, 6, 8, 10].map((x) =>
            <polyline key={x} points={points([[x, -6, 0], [x, 6, 0]])} stroke="#8dbf7d" strokeWidth="1" opacity=".45" />)}
          {solid(obstacles[0], ["#e47b5d", "#c96049", "#ffaf83"])}
          {[2.55, 3.65, 4.75].map((x) => <polygon key={x} points={points([
            [x, 1.751, 1.45], [x + .62, 1.751, 1.45], [x + .62, 1.751, 2.6], [x, 1.751, 2.6],
          ])} fill="#f8bd9e" />)}
          {[...routes].reverse().map((route) => (
            <g key={route.id}>
              <polyline points={points(route.waypoints)} fill="none" stroke="#fffefa" strokeWidth={route.rank === 1 ? 9 : 5} strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={points(route.waypoints)} fill="none" stroke={["#3448bd", "#724caf", "#a46312"][route.rank - 1]} strokeWidth={route.rank === 1 ? 5 : 3} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={route.rank === 1 ? undefined : "7 7"} />
            </g>
          ))}
          {[start, goal].map((point, index) => {
            const [cx, cy] = project(point);
            return <circle key={index} cx={cx} cy={cy} r="10" fill={index ? "#ff7957" : "#a8df8e"} stroke="#202a3b" strokeWidth="2" />;
          })}
        </svg>
        <div style={{ display: "flex", fontSize: 19, color: "#202a3b", fontWeight: 700 }}>{routes.length} validated routes</div>
      </div>
    </div>,
    size,
  );
}
