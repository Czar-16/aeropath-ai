import type { StudioScene } from "./contracts.ts";
import type { Obstacle } from "../contracts.ts";

const base = {
  bounds: { min: [-4, -6, 0], max: [12, 6, 8] },
  start: [-3, 0, 2.5], goal: [11, 0, 2.5],
  max_altitude: 6.5, max_distance: 33, clearance: 0.6, preference: "shortest",
} as const;
const box = (id: string, min: Obstacle["min"], max: Obstacle["max"]): Obstacle => ({ id, min, max });

function preset(id: string, name: string, description: string, obstacles: Obstacle[], limits = {}): {
  name: string; description: string; scene: StudioScene;
} {
  return { name, description, scene: { ...base, ...limits, id, obstacles } };
}

export const presets = [
  preset("open-space", "Open Space", "See the direct path and compare it with longer alternatives.", []),
  preset("central-obstacle", "Central Obstacle", "Route around or over a box that blocks the direct path.", [
    box("Core", [2, -1.75, 0], [6, 1.75, 4]),
  ]),
  preset("narrow-passage", "Narrow Passage", "Thread two walls with a small clearance margin.", [
    box("South wall", [2, -6, 0], [6, -0.45, 8]),
    box("North wall", [2, 0.95, 0], [6, 6, 8]),
  ], { clearance: 0.55 }),
  preset("altitude-challenge", "Altitude Challenge", "Climb over a ledge beneath a low flight ceiling.", [
    box("Ledge", [1.5, -6, 0], [6.5, 6, 4.8]),
  ], { max_altitude: 5.7, clearance: 0.55 }),
  preset("clearance-challenge", "Clearance Challenge", "Trade extra distance for more room around two obstacles.", [
    box("Crate A", [0, -2.7, 0], [3, 0.25, 3.5]),
    box("Crate B", [5, 1.4, 0], [8, 4.4, 4.3]),
  ]),
  preset("impossible-crossing", "Impossible Crossing", "Inspect the plane every path must cross through a solid wall.", [
    box("Bulkhead", [3, -6, 0], [4.5, 6, 8]),
  ]),
] as const;

export const defaultScene = presets[1].scene;
