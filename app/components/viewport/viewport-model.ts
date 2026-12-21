import type { StudioScene } from "../../../src/studio/contracts.ts";
import { distance3D, interpolatePoint } from "../../../src/geometry.ts";
import type { Aabb, Point3 } from "../../../src/geometry.ts";
import type { Plan } from "../../../src/studio/plan.ts";

export const viewNames = {
  perspective: "Perspective",
  top: "Top",
  front: "Front",
  side: "Side",
} as const;

export type View = keyof typeof viewNames;
export type CameraPose = { view: View; target: Point3; position: Point3; zoom: number };
export function createCameraSync() {
  const listeners = new Map<string, (pose: CameraPose) => void>();
  let latest: CameraPose | undefined;
  return {
    subscribe(id: string, receive: (pose: CameraPose) => void) {
      listeners.set(id, receive);
      if (latest) receive(latest);
      return () => { listeners.delete(id); };
    },
    publish(id: string, pose: CameraPose) {
      latest = pose;
      for (const [peer, receive] of listeners) {
        if (peer !== id) receive(pose);
      }
    },
  };
}
export type CameraSync = ReturnType<typeof createCameraSync>;

export type TransformMode = "translate" | "scale";
export type DisplayMode = "playground" | "technical";
export type PlaybackPose = { point: Point3; direction: Point3 };
export type CameraCommand = { id: number; fit: number; zoom: number; kind: "in" | "out" | "fit" };

export interface ViewportProps {
  scene: StudioScene;
  routes?: Plan["routes"];
  selected?: number | null;
  recommended?: number | null;
  hidden?: readonly number[];
  proof?: Plan["proof"];
  explored?: readonly Point3[];
  draft?: { points: readonly Point3[]; invalidSegments: readonly number[] };
  playback?: Point3 | PlaybackPose | null;
  appearance?: "studio";
  displayMode?: DisplayMode;
  defaultDisplayMode?: DisplayMode;
  onDisplayModeChange?: (mode: DisplayMode) => void;
  presentation?: boolean;
  previewFlight?: boolean;
  showClearance?: boolean;
  selection?: string | null;
  onSelectObstacle?: (id: string) => void;
  onMovePoint?: (endpoint: "start" | "goal", point: Point3) => void;
  onTransformObstacle?: (id: string, min: Point3, max: Point3) => void;
  compact?: boolean;
  view?: View;
  syncCamera?: CameraSync;
  onViewChange?: (view: View) => void;
}

export type CanvasSceneProps = ViewportProps & {
  view: View;
  command: CameraCommand;
  transform: TransformMode;
  displayMode: DisplayMode;
};

export const viewportColors = {
  background: "#ebeff7",
  grid: "#c8d2e1",
  majorGrid: "#a6b7cf",
  boundary: "#6b7d9b",
  start: "#27674c",
  goal: "#b74327",
  draft: "#7850b4",
  invalid: "#bc3542",
  proof: "#bc3542",
  clearance: "#916000",
  search: "#795caa",
  ranks: ["#3656dc", "#784bb4", "#a85a15"],
} as const;

export const studioPlaygroundColors = {
  ink: "#16133A",
  grass: { top: "#B9EE8C", front: "#7CC65A", side: "#5EA844" },
  obstacle: { top: "#DFCBFF", front: "#B48CFF", side: "#8D5FE6" },
  start: "#7FE0B0",
  goal: "#FF6B57",
} as const;

export type RoutePattern = "solid" | "dashed" | "dotted";
const studioRouteStrokes = [
  { color: "#3447D4", pattern: "solid" },
  { color: "#8D5FE6", pattern: "dashed" },
  { color: "#D9532B", pattern: "dotted" },
] as const;

export function routePlaybackPose(waypoints: readonly Point3[], length: number, fraction: number): PlaybackPose {
  let remaining = Math.max(0, Math.min(1, fraction)) * length;
  let direction: Point3 = [1, 0, 0];
  for (let index = 1; index < waypoints.length; index++) {
    const start = waypoints[index - 1];
    const end = waypoints[index];
    const distance = distance3D(start, end);
    if (distance === 0) continue;
    direction = [(end[0] - start[0]) / distance, (end[1] - start[1]) / distance, (end[2] - start[2]) / distance];
    if (remaining < distance) return { point: interpolatePoint(start, end, remaining / distance), direction };
    remaining -= distance;
  }
  return { point: waypoints.at(-1) ?? [0, 0, 0], direction };
}

export function playbackPose(playback: NonNullable<ViewportProps["playback"]>): PlaybackPose {
  return "point" in playback ? playback : { point: playback, direction: [1, 0, 0] };
}

export function routeColor(rank: number) {
  return viewportColors.ranks[rank - 1] ?? viewportColors.ranks[0];
}

export function routeStroke(rank: number, recommended: boolean, studioPlayground = false): { color: string; pattern: RoutePattern } {
  if (studioPlayground) return studioRouteStrokes[rank - 1] ?? studioRouteStrokes[0];
  return { color: routeColor(rank), pattern: recommended ? "solid" : "dashed" };
}

export function boxCenter({ min, max }: Aabb): Point3 {
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

export function boxSize({ min, max }: Aabb): Point3 {
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

export function viewMetrics(bounds: Aabb) {
  const size = boxSize(bounds);
  const span = Math.max(1, ...size);
  const step = 10 ** Math.floor(Math.log10(span / 12));
  const cells = span / step;
  return { span, size, center: boxCenter(bounds), step: step * (cells > 50 ? 5 : cells > 25 ? 2 : 1) };
}

export function projectionAxes(view: View): readonly [0 | 1 | 2, 0 | 1 | 2] {
  if (view === "side") return [1, 2];
  return view === "front" ? [0, 2] : [0, 1];
}

export function coordinateName(axis: number) {
  return ["X", "Y", "Z"][axis];
}
