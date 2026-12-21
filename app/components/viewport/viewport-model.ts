import type { StudioScene } from "../../../src/studio/contracts.ts";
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
  playback?: Point3 | null;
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
};

export const viewportColors = {
  background: "#0a1018",
  grid: "#1b2c3e",
  majorGrid: "#293e53",
  boundary: "#354e65",
  start: "#7ae9ba",
  goal: "#ff9f77",
  draft: "#c1b0f3",
  invalid: "#ff737e",
  proof: "#ff737e",
  clearance: "#fae9a3",
  search: "#72bad7",
  ranks: ["#5edcf4", "#f6ad72", "#a7a7ff"],
} as const;

export function routeColor(rank: number) {
  return viewportColors.ranks[rank - 1] ?? viewportColors.ranks[0];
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
